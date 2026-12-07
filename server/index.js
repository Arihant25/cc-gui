// cc-gui server. Hosts web/dist and a WebSocket at /ws on 127.0.0.1 only.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { loadConfig, saveConfig, expandHome, loadCosts, addCost } from './config.js'
import { loadOrCreateToken, checkUpgrade, allowedOrigin } from './auth.js'
import { listSessions, sessionHistory } from './sessions.js'
import { loadSdk, startTurn, editPatch, safeMode, usingFallback } from './runner.js'
import { listDir, readFile, saveUpload } from './files.js'
import { createAdb, screenActions } from './adb.js'
import { createLimits } from './limits.js'
import { createSystem } from './system.js'
import { execFile } from 'node:child_process'

const HOST = '127.0.0.1'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'web', 'dist')
const MAX_EVENTS = 2000
// Changes on every start, so the app can tell that the server restarted and its seq numbers began again.
const BOOT_ID = crypto.randomUUID()

let config = loadConfig()
const PORT = Number(process.env.CC_GUI_PORT || config.port || 8787)
const ORIGIN = allowedOrigin(PORT)
const { token } = loadOrCreateToken()
const costs = loadCosts()
await loadSdk()

// ---- Event log. Every event gets a rising seq so a client can ask for what it missed.
let seq = 0
const log = []
const clients = new Set()

function broadcast (msg) {
  const data = JSON.stringify(msg)
  for (const ws of clients) if (ws.readyState === 1) ws.send(data)
}

const limits = createLimits(l => broadcast({ type: 'limits', limits: l }))

const adb = createAdb({
  getSerial: () => config.adbSerial,
  onStatus: st => broadcast({ type: 'adb_status', status: st }),
  onFrame: (png, viewers, took) => {
    for (const ws of viewers) {
      if (ws.readyState !== 1) continue
      ws.send(JSON.stringify({ type: 'frame_meta', took, at: Date.now() }))
      ws.send(png, { binary: true })
    }
  },
  onSlow: ms => broadcast({ type: 'screen_slow', ms })
})

const system = createSystem({
  shell: cmd => adb.shell(cmd),
  active: () => clients.size > 0,
  onChange: st => broadcast({ type: 'system', system: st })
})

// Phone notifications for when the app cannot show its own. A connected app shows them through its
// service worker, so the server only posts one when no app is connected. It uses Termux:API when it
// is installed, and Android's own notification command over adb otherwise.
let hasTermuxNotify = false
execFile('sh', ['-c', 'command -v termux-notification'], (err, out) => { hasTermuxNotify = !err && !!String(out).trim() })
function phoneNotify (title, body) {
  if (clients.size > 0) return
  const text = String(body || '').slice(0, 200)
  if (hasTermuxNotify) {
    execFile('termux-notification', ['--id', 'cc-gui', '--title', title, '--content', text], () => {})
    return
  }
  const st = adb.status()
  if (!st.connected) return
  // adb shell joins its arguments into one command line, so quote them for the device shell.
  const q = v => "'" + String(v).replace(/'/g, "'\\''") + "'"
  execFile('adb', ['-s', st.serial, 'shell', `cmd notification post -S bigtext -t ${q(title)} cc-gui ${q(text)}`], { timeout: 8000 }, () => {})
}

function record (ev) {
  ev.seq = ++seq
  ev.ts = Date.now()
  log.push(ev)
  if (log.length > MAX_EVENTS) log.shift()
  broadcast(ev)
  return ev
}

// ---- Turns
const runs = new Map() // runId -> run
const pending = new Map() // requestId -> { resolve, event, run }
const sessionAllows = new Map() // chatId -> Set of allow keys

function allowKey (tool, input) {
  if (tool === 'Bash') {
    const cmd = String((input && input.command) || '').trim()
    return 'Bash:' + (cmd.split(/\s+/)[0] || '')
  }
  return tool
}

function permissionKind (tool) {
  if (tool === 'Edit' || tool === 'MultiEdit' || tool === 'Write' || tool === 'NotebookEdit') return 'edit'
  if (tool === 'Bash') return 'command'
  if (tool === 'ExitPlanMode') return 'plan'
  return 'tool'
}

function runEmitter (run) {
  // Text deltas are joined for 60 ms so a long answer does not fill the replay buffer.
  let textBuf = ''
  let timer = null
  const flush = () => {
    if (timer) { clearTimeout(timer); timer = null }
    if (textBuf) {
      record({ type: 'text_delta', runId: run.id, chatId: run.chatId, text: textBuf })
      textBuf = ''
    }
  }
  const emit = ev => {
    if (ev.type === 'text_delta') {
      textBuf += ev.text
      if ((run.lastText || '').length < 300) run.lastText = (run.lastText || '') + ev.text
      if (!timer) timer = setTimeout(flush, 60)
      if (run.step !== 'Writing the reply') setStep(run, 'Writing the reply')
      return
    }
    flush()
    if (ev.type === 'session') {
      run.sessionId = ev.sessionId
    } else if (ev.type === 'step') {
      setStep(run, ev.label)
      return
    } else if (ev.type === 'rate_limit') {
      limits.fromSdk(ev.info)
      return
    } else if (ev.type === 'tool_use') {
      run.lastText = ''
      setStep(run, 'Running ' + ev.name)
      for (const a of screenActions(ev.name, ev.input, adb.status().size)) {
        record({ type: 'screen_action', runId: run.id, chatId: run.chatId, ...a })
      }
    } else if (ev.type === 'tool_result') {
      setStep(run, 'Waiting for the model')
    } else if (ev.type === 'result') {
      ev.total = addCost(costs, ev.sessionId, ev)
      run.sessionId = ev.sessionId || run.sessionId
    }
    record({ ...ev, runId: run.id, chatId: run.chatId })
  }
  emit.flush = flush
  return emit
}

function setStep (run, label) {
  run.step = label
  run.stepSince = Date.now()
  record({ type: 'step', runId: run.id, chatId: run.chatId, label })
}

function askPermission (run, emit) {
  return (tool, input, { signal }) => {
    if (tool === 'AskUserQuestion') {
      return Promise.resolve({ behavior: 'deny', message: 'The cc-gui app cannot show this question form. Ask the question in plain text in your reply and wait for the answer.' })
    }
    const allows = sessionAllows.get(run.chatId)
    if (allows && allows.has(allowKey(tool, input))) return Promise.resolve({ behavior: 'allow', updatedInput: input })
    emit.flush()
    const requestId = crypto.randomUUID()
    return new Promise(resolve => {
      const event = record({
        type: 'permission_request',
        runId: run.id,
        chatId: run.chatId,
        requestId,
        tool,
        kind: permissionKind(tool),
        input,
        patch: editPatch(tool, input, run.cwd)
      })
      pending.set(requestId, { resolve, event, run, input })
      setStep(run, 'Waiting for your approval')
      phoneNotify('Claude is waiting for your approval', tool)
      signal.addEventListener('abort', () => {
        if (pending.has(requestId)) settlePermission(requestId, 'deny', 'The turn was stopped.')
      }, { once: true })
    })
  }
}

function settlePermission (requestId, decision, note) {
  const p = pending.get(requestId)
  if (!p) return
  pending.delete(requestId)
  if (decision === 'session') {
    if (!sessionAllows.has(p.run.chatId)) sessionAllows.set(p.run.chatId, new Set())
    sessionAllows.get(p.run.chatId).add(allowKey(p.event.tool, p.input))
  }
  record({ type: 'permission_resolved', runId: p.run.id, chatId: p.run.chatId, requestId, decision })
  if (decision === 'once' || decision === 'session') {
    p.resolve({ behavior: 'allow', updatedInput: p.input })
  } else {
    const msg = note && note.trim() ? 'The user denied this. Their note: ' + note.trim().slice(0, 2000) : 'The user denied this.'
    p.resolve({ behavior: 'deny', message: msg })
  }
}

function startRun (msg) {
  const cwd = path.resolve(expandHome(String(msg.cwd || '')))
  if (!msg.cwd || !isDir(cwd)) return { error: `The folder ${msg.cwd || '(none)'} does not exist. Pick another project.` }
  const text = String(msg.text || '').trim()
  if (!text) return { error: 'The prompt is empty.' }
  for (const r of runs.values()) {
    if (r.chatId === msg.chatId) return { error: 'This chat is already running. Tap Stop first.' }
  }
  const run = {
    id: crypto.randomUUID(),
    chatId: String(msg.chatId || crypto.randomUUID()),
    cwd,
    sessionId: msg.sessionId || null,
    mode: safeMode(msg.mode),
    startedAt: Date.now(),
    step: 'Starting Claude Code',
    stepSince: Date.now(),
    text
  }
  runs.set(run.id, run)
  record({ type: 'turn_start', runId: run.id, chatId: run.chatId, cwd, mode: run.mode, text })
  const emit = runEmitter(run)
  run.handle = startTurn({
    text,
    cwd,
    sessionId: run.sessionId,
    attachments: msg.attachments,
    mode: run.mode,
    model: msg.model || config.model || ''
  }, emit, askPermission(run, emit))
  run.handle.done.finally(() => {
    emit.flush()
    for (const [id, p] of pending) if (p.run === run) settlePermission(id, 'deny', 'The turn ended.')
    runs.delete(run.id)
    record({ type: 'turn_end', runId: run.id, chatId: run.chatId, sessionId: run.sessionId })
    phoneNotify('Claude finished', run.lastText || run.cwd)
  })
  return { runId: run.id }
}

function isDir (p) {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

function runSummary (r) {
  return { runId: r.id, chatId: r.chatId, cwd: r.cwd, sessionId: r.sessionId, mode: r.mode, startedAt: r.startedAt, step: r.step, stepSince: r.stepSince, text: r.text }
}

// ---- RPC calls from the app
const rpc = {
  projects () {
    const out = []
    const seen = new Set()
    for (const root of config.roots) {
      const dir = path.resolve(expandHome(root))
      let entries = []
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue
        const p = path.join(dir, e.name)
        if (seen.has(p)) continue
        seen.add(p)
        let mtime = 0
        try { mtime = fs.statSync(p).mtimeMs } catch {}
        out.push({ name: e.name, path: p, mtime })
      }
    }
    out.sort((a, b) => b.mtime - a.mtime)
    return { roots: config.roots, projects: out }
  },
  folders ({ path: p, hidden } = {}) {
    const full = path.resolve(expandHome(String(p || '~')))
    let entries
    try {
      entries = fs.readdirSync(full, { withFileTypes: true })
    } catch {
      throw new Error(`Can't open ${full}. It may not exist, or Termux may not have access to it.`)
    }
    const folders = entries
      .filter(e => (hidden || !e.name.startsWith('.')) && (e.isDirectory() || (e.isSymbolicLink() && isDir(path.join(full, e.name)))))
      .map(e => ({ name: e.name, path: path.join(full, e.name) }))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 500)
    const parent = path.dirname(full)
    return { path: full, parent: parent === full ? null : parent, folders }
  },
  check_folder ({ path: p }) {
    const full = path.resolve(expandHome(String(p || '')))
    return { path: full, ok: isDir(full) }
  },
  sessions ({ query } = {}) {
    return listSessions({ query: String(query || '') }).map(s => ({ ...s, total: costs[s.id] || null }))
  },
  session_history ({ sessionId }) {
    const h = sessionHistory(String(sessionId || ''))
    if (!h) throw new Error('That session file is gone. It may have been cleaned up by Claude Code.')
    return { ...h, total: costs[h.sessionId] || null }
  },
  files ({ cwd, path: rel }) {
    return listDir(expandHome(String(cwd || '')), String(rel || ''))
  },
  file ({ cwd, path: rel }) {
    return readFile(expandHome(String(cwd || '')), String(rel || ''))
  },
  upload ({ cwd, name, type, data }) {
    return saveUpload(expandHome(String(cwd || '')), { name, type, data })
  },
  adb_retry () {
    return adb.retry()
  },
  config_get () {
    return { roots: config.roots, model: config.model, adbSerial: config.adbSerial, snippets: config.snippets, port: PORT, fallback: usingFallback() }
  },
  config_set (patch) {
    config = saveConfig(config, patch || {})
    return rpc.config_get()
  }
}

function onMessage (ws, raw, isBinary) {
  if (isBinary) return
  let msg
  try {
    msg = JSON.parse(raw)
  } catch {
    return
  }
  const reply = obj => ws.readyState === 1 && ws.send(JSON.stringify(obj))
  switch (msg.type) {
    case 'hello': {
      const last = Number(msg.lastSeq) || 0
      const first = log.length ? log[0].seq : seq + 1
      const gap = last > 0 && (msg.bootId !== BOOT_ID || last < first - 1)
      reply({
        type: 'welcome',
        bootId: BOOT_ID,
        seq,
        gap,
        runs: [...runs.values()].map(runSummary),
        pending: [...pending.values()].map(p => p.event),
        fallback: usingFallback(),
        limits: limits.get(),
        system: system.get(),
        adb: adb.status()
      })
      if (last > 0 && !gap) for (const ev of log) if (ev.seq > last) reply(ev)
      break
    }
    case 'replay': {
      // After a full reload the app asks for every buffered event of a turn that is still running.
      for (const ev of log) if (ev.runId === msg.runId) reply(ev)
      break
    }
    case 'prompt':
      reply({ type: 'prompt_ack', clientId: msg.clientId, ...startRun(msg) })
      break
    case 'interrupt': {
      const run = runs.get(msg.runId)
      if (run) {
        setStep(run, 'Stopping')
        run.handle.interrupt()
      }
      break
    }
    case 'permission':
      settlePermission(String(msg.requestId), msg.decision === 'once' || msg.decision === 'session' ? msg.decision : 'deny', msg.note)
      break
    case 'visibility':
      ws.visible = !!msg.visible
      if (!ws.visible) adb.unwatch(ws)
      break
    case 'screen':
      if (msg.on) adb.watch(ws)
      else adb.unwatch(ws)
      break
    case 'set_mode': {
      const run = runs.get(msg.runId)
      if (run) {
        run.mode = safeMode(msg.mode)
        run.handle.setMode(run.mode)
      }
      break
    }
    case 'rpc': {
      const fn = rpc[msg.method]
      Promise.resolve()
        .then(() => {
          if (!fn) throw new Error('Unknown call ' + msg.method)
          return fn(msg.params || {})
        })
        .then(result => reply({ type: 'rpc_result', id: msg.id, result }))
        .catch(err => reply({ type: 'rpc_result', id: msg.id, error: err.message }))
      break
    }
  }
}

// ---- Static files
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  `connect-src 'self' ws://127.0.0.1:${PORT}`,
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'"
].join('; ')

function serveStatic (req, res) {
  const url = new URL(req.url, ORIGIN)
  if (url.pathname === '/api/ping') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end('{"ok":true}')
    return
  }
  let rel = decodeURIComponent(url.pathname)
  if (rel.endsWith('/')) rel += 'index.html'
  let file = path.join(DIST, path.normalize(rel))
  if (!file.startsWith(DIST + path.sep)) {
    res.writeHead(400)
    res.end()
    return
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) file = path.join(DIST, 'index.html')
  if (!fs.existsSync(file)) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('web/dist is missing. Run npm run build in the cc-gui folder, then reload.')
    return
  }
  const ext = path.extname(file)
  const headers = {
    'content-type': TYPES[ext] || 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': CSP,
    'cache-control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
  }
  if (req.method === 'HEAD') {
    res.writeHead(200, headers)
    res.end()
    return
  }
  res.writeHead(200, headers)
  fs.createReadStream(file).pipe(res)
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    res.end()
    return
  }
  serveStatic(req, res)
})

const wss = new WebSocketServer({ noServer: true, maxPayload: 20 * 1024 * 1024 })

server.on('upgrade', (req, socket, head) => {
  const reason = checkUpgrade(req, token, PORT)
  if (reason) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
    socket.destroy()
    console.log('Refused a socket:', reason)
    return
  }
  wss.handleUpgrade(req, socket, head, ws => {
    clients.add(ws)
    ws.isAlive = true
    ws.on('pong', () => { ws.isAlive = true })
    ws.on('message', (raw, isBinary) => onMessage(ws, raw, isBinary))
    ws.visible = true
    ws.on('close', () => { clients.delete(ws); adb.unwatch(ws) })
    ws.on('error', () => { clients.delete(ws); adb.unwatch(ws) })
  })
})

// Drop sockets that stop answering pings, so a sleeping phone does not keep dead clients.
setInterval(() => {
  for (const ws of clients) {
    if (!ws.isAlive) { ws.terminate(); clients.delete(ws); continue }
    ws.isAlive = false
    ws.ping()
  }
}, 20000).unref()

server.listen(PORT, HOST, () => {
  console.log(`cc-gui is running. Open this link in Chrome:\n${ORIGIN}/#t=${token}`)
  if (usingFallback()) console.log('Running in fallback mode with claude -p. Approvals in the app are off.')
})

server.on('error', err => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} is in use. Stop the other server with: tmux kill-session -t cc-gui`)
  else console.error(err.message)
  process.exit(1)
})
