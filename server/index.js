// cc-gui server. Hosts web/dist and a WebSocket at /ws on 127.0.0.1 only.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { getToolImage } from './toolimages.js'
import { listAccounts, switchAccount, removeAccount, startLogin, finishLogin, cancelLogin } from './accounts.js'
import { WebSocketServer } from 'ws'
import { loadConfig, saveConfig, expandHome, loadCosts, addCost } from './config.js'
import { loadOrCreateToken, checkUpgrade, allowedOrigin } from './auth.js'
import { listSessions, sessionHistory } from './sessions.js'
import { loadSdk, startTurn, editPatch, safeMode, usingFallback, attachmentNote } from './runner.js'
import { listDir, readFile, saveUpload, readImage } from './files.js'
import { createAdb, screenActions } from './adb.js'
import { createLimits } from './limits.js'
import { createSystem } from './system.js'
import { createControl } from './control.js'
import { execFile } from 'node:child_process'
import os from 'node:os'

const HOST = '127.0.0.1'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST = path.join(ROOT, 'web', 'dist')
const MAX_EVENTS = 2000
// The log is also capped by size, because edit events can carry large diffs.
const MAX_LOG_BYTES = 8 * 1024 * 1024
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
const eventSize = new WeakMap()
let logBytes = 0
const clients = new Set()

function anyVisible () {
  for (const ws of clients) if (ws.visible && ws.readyState === 1) return true
  return false
}

function broadcast (msg) {
  const data = JSON.stringify(msg)
  for (const ws of clients) if (ws.readyState === 1) ws.send(data)
}

const limits = createLimits(l => broadcast({ type: 'limits', limits: l }))
limits.startPolling(() => anyVisible())

// adb is only used once a command runs, after it is set below.
const control = createControl({ shell: cmd => adb.shell(cmd) })
const adb = createAdb({
  getSerial: () => config.adbSerial,
  onStatus: st => {
    broadcast({ type: 'adb_status', status: st })
    if (st.connected) control.recover()
  },
  onFrame: (png, viewers, took) => {
    for (const ws of viewers) {
      if (ws.readyState !== 1) continue
      // A viewer that is not keeping up skips frames instead of piling them up in memory.
      if (ws.bufferedAmount > 2 * 1024 * 1024) continue
      ws.send(JSON.stringify({ type: 'frame_meta', took, at: Date.now() }))
      ws.send(png, { binary: true })
    }
  },
  onSlow: ms => broadcast({ type: 'screen_slow', ms })
})

const system = createSystem({
  shell: cmd => adb.shell(cmd),
  active: () => anyVisible(),
  onChange: st => broadcast({ type: 'system', system: st })
})

// Phone notifications for when the app cannot show its own. A connected app shows them through its
// service worker, so the server only posts one when no app is visible. A page Chrome has frozen in
// the background keeps its socket for a while but cannot show anything. It uses Termux:API when it
// is installed, and Android's own notification command over adb otherwise.
let hasTermuxNotify = false
execFile('sh', ['-c', 'command -v termux-notification'], (err, out) => { hasTermuxNotify = !err && !!String(out).trim() })
// Notifications when Claude finishes or needs approval. The app shows its own, which open the
// app when tapped, and tells the server it did. Only when no app confirms within a few seconds,
// for example because Chrome froze it in the background or it is closed, does the server post
// one through Termux:API or adb instead. Those cannot open the app, but they still arrive.
const NOTE_WAIT_MS = 4000
const noteTimers = new Map() // note key -> timer

function noteKey () {
  return anyVisible() ? null : crypto.randomUUID()
}

function phoneNotify (key, title, body) {
  if (!key) return
  const wait = [...clients].some(ws => ws.readyState === 1) ? NOTE_WAIT_MS : 0
  noteTimers.set(key, setTimeout(() => {
    noteTimers.delete(key)
    deviceNotify(title, body)
  }, wait))
}

function noteShown (key) {
  const t = noteTimers.get(key)
  if (t) clearTimeout(t)
  noteTimers.delete(key)
}

function deviceNotify (title, body) {
  if (anyVisible()) return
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
  const size = JSON.stringify(ev).length
  eventSize.set(ev, size)
  log.push(ev)
  logBytes += size
  while (log.length > 1 && (log.length > MAX_EVENTS || logBytes > MAX_LOG_BYTES)) logBytes -= eventSize.get(log.shift()) || 0
  broadcast(ev)
  return ev
}

// ---- Turns
const runs = new Map() // runId -> run
const pending = new Map() // requestId -> { resolve, event, run }
const sessionAllows = new Map() // chatId -> Set of allow keys

function allowKey (tool, input) {
  if (tool === 'Bash') {
    // The whole command, so allowing `git status` does not also allow `git push --force`.
    return 'Bash:' + String((input && input.command) || '').trim()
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
      const acts = screenActions(ev.name, ev.input, adb.status().size)
      for (const a of acts) {
        record({ type: 'screen_action', runId: run.id, chatId: run.chatId, ...a })
      }
      if (acts.length) control.action(path.basename(run.cwd))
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
      const note = noteKey()
      const event = record({
        type: 'permission_request',
        note,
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
      phoneNotify(note, 'Claude is waiting for your approval', tool)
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
  // A prompt can be only images. Claude Code still needs some text, so say what to do with them.
  const hasImages = Array.isArray(msg.attachments) && msg.attachments.length > 0
  const shown = String(msg.text || '').trim()
  const text = shown || (hasImages ? 'Look at the attached image.' : '')
  if (!text) return { error: 'The prompt is empty.' }
  for (const r of runs.values()) {
    if (r.chatId === msg.chatId) return { error: 'This chat is already running. Tap Stop first.' }
    if (msg.sessionId && r.sessionId === msg.sessionId) return { error: 'This session is already running in another chat. Open it from Sessions, or wait for it to finish.' }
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
    text: shown
  }
  runs.set(run.id, run)
  record({ type: 'turn_start', runId: run.id, chatId: run.chatId, cwd, mode: run.mode, text: shown, attachments: Array.isArray(msg.attachments) ? msg.attachments.map(String).slice(0, 20) : [] })
  const emit = runEmitter(run)
  run.emit = emit
  run.handle = startTurn({
    text,
    cwd,
    sessionId: run.sessionId,
    attachments: msg.attachments,
    mode: run.mode,
    model: msg.model || config.model || '',
    // Shows on the phone that Claude is about to control it, before the command runs.
    beforeTool: (tool, input) => {
      if (screenActions(tool, input, adb.status().size).length) return control.action(path.basename(run.cwd))
    }
  }, emit, askPermission(run, emit))
  run.handle.done.finally(() => {
    emit.flush()
    for (const [id, p] of pending) if (p.run === run) settlePermission(id, 'deny', 'The turn ended.')
    runs.delete(run.id)
    const note = noteKey()
    record({ type: 'turn_end', runId: run.id, chatId: run.chatId, sessionId: run.sessionId, note, noteText: note ? String(run.lastText || run.cwd).slice(0, 200) : undefined })
    phoneNotify(note, 'Claude finished', run.lastText || run.cwd)
    limits.poll()
    if (runs.size === 0) control.end()
    if (restartPending && runs.size === 0) restartNow()
  })
  return { runId: run.id }
}

// Adds a prompt sent while a turn runs to that turn, so Claude reads it after its current tool
// call instead of after the whole turn.
function injectPrompt (msg) {
  const run = runs.get(msg.runId)
  if (!run || run.step === 'Stopping') return { error: 'The turn has ended.' }
  const hasImages = Array.isArray(msg.attachments) && msg.attachments.length > 0
  const shown = String(msg.text || '').trim()
  const text = shown || (hasImages ? 'Look at the attached image.' : '')
  if (!text) return { error: 'The prompt is empty.' }
  const attachments = hasImages ? msg.attachments.map(String).slice(0, 20) : []
  if (!run.handle.inject(text + attachmentNote(attachments))) return { error: 'This turn cannot take more prompts.' }
  run.emit.flush()
  run.lastText = ''
  record({ type: 'user_inject', runId: run.id, chatId: run.chatId, clientId: String(msg.clientId || ''), text: shown, attachments })
  return { ok: true }
}

function isDir (p) {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

function folderName (name) {
  const n = String(name || '').trim()
  if (!n || n === '.' || n === '..' || /[/\0]/.test(n) || n.length > 255) throw new Error('Pick a folder name without slashes.')
  return n
}

// Checks the real location, so a link to a protected folder can't get around the checks.
// The last part stays as given, so deleting or renaming a link changes only the link.
function realFolderPath (p) {
  const full = path.resolve(expandHome(String(p || '')))
  try {
    return path.join(fs.realpathSync(path.dirname(full)), path.basename(full))
  } catch {
    throw new Error('That folder is already gone.')
  }
}

// Folders the app must never delete or rename: anything outside the home folder or shared storage, the home
// folder itself, its hidden folders (Claude Code, config, caches), cc-gui itself, and folders with a running turn.
// Restarting: the server exits with 75 and the loop in scripts/start.sh starts it again with the
// code on disk. With a turn running, it waits until the last turn ends.
const RESTART_CODE = 75
let restartPending = false
function restartNow () {
  console.log('Restarting.')
  setTimeout(() => process.exit(RESTART_CODE), 300)
}

function protectedFolder (full, verb = 'delete') {
  const home = os.homedir()
  const under = (p, root) => p === root || p.startsWith(root + path.sep)
  const roots = [home, '/sdcard', '/storage/emulated/0', '/data/data/com.termux/files/home']
  const root = roots.find(r => under(full, r))
  if (!root) return `cc-gui only ${verb}s folders inside your home folder or the phone's storage.`
  if (full === root) return `cc-gui doesn't ${verb} your home folder or the phone's storage.`
  const top = path.relative(root, full).split(path.sep)[0]
  if (root === home && top.startsWith('.')) return `Hidden folders in your home folder hold settings, so cc-gui does not ${verb} them.`
  // cc-gui's own folder, anything inside it, and any folder that contains it.
  if (under(ROOT, full) || under(full, ROOT)) return 'That folder holds cc-gui itself.'
  for (const r of runs.values()) if (under(r.cwd, full)) return 'Claude is working in that folder. Stop the turn first.'
  return null
}

function runSummary (r) {
  return { runId: r.id, chatId: r.chatId, cwd: r.cwd, sessionId: r.sessionId, mode: r.mode, startedAt: r.startedAt, step: r.step, stepSince: r.stepSince, text: r.text }
}

// ---- RPC calls from the app
const rpc = {
  accounts: () => listAccounts(),
  account_switch: ({ id } = {}) => switchAccount(id, runs.size > 0),
  account_remove: ({ id } = {}) => removeAccount(id),
  account_login: ({ console: c } = {}) => startLogin({ console: !!c }),
  account_login_code: ({ code } = {}) => finishLogin(code, runs.size > 0),
  account_login_cancel: () => cancelLogin(),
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
  make_folder ({ parent, name } = {}) {
    const base = path.resolve(expandHome(String(parent || '~')))
    const n = folderName(name)
    const full = path.join(base, n)
    try {
      fs.mkdirSync(full)
    } catch (e) {
      if (e.code === 'EEXIST') throw new Error(`${n} already exists here.`)
      throw new Error(`Can't make ${n} here. Termux may not have access to this folder.`)
    }
    return { path: full }
  },
  rename_folder ({ path: p, name } = {}) {
    const full = realFolderPath(p)
    const why = protectedFolder(full, 'rename')
    if (why) throw new Error(why)
    const n = folderName(name)
    const to = path.join(path.dirname(full), n)
    if (to === full) return { path: full }
    if (fs.existsSync(to)) throw new Error(`${n} already exists here.`)
    try {
      fs.renameSync(full, to)
    } catch {
      throw new Error(`Can't rename it to ${n}. Termux may not have access to this folder.`)
    }
    return { path: to }
  },
  delete_folder ({ path: p } = {}) {
    const full = realFolderPath(p)
    const why = protectedFolder(full)
    if (why) throw new Error(why)
    let st
    try { st = fs.lstatSync(full) } catch { throw new Error('That folder is already gone.') }
    if (st.isSymbolicLink()) fs.unlinkSync(full)
    else if (st.isDirectory()) fs.rmSync(full, { recursive: true, force: true })
    else throw new Error('That is not a folder.')
    const parent = path.dirname(full)
    return { path: full, parent }
  },
  tool_image ({ sessionId, id }) {
    return getToolImage(sessionId, id)
  },
  image ({ cwd, path: rel }) {
    return readImage(expandHome(String(cwd || '')), String(rel || ''))
  },
  runs () {
    return { runs: [...runs.values()].map(runSummary), pending: [...pending.values()].map(p => p.event) }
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
  restart () {
    if (runs.size === 0) {
      restartNow()
      return { restarting: true }
    }
    restartPending = true
    return { restarting: false, waiting: runs.size }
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
    case 'inject':
      reply({ type: 'inject_ack', clientId: msg.clientId, ...injectPrompt(msg) })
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
    case 'notified':
      noteShown(String(msg.key || ''))
      break
    case 'visibility':
      ws.visible = !!msg.visible
      if (ws.visible) limits.poll()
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
  let rel
  try {
    rel = decodeURIComponent(url.pathname)
  } catch {
    res.writeHead(400)
    res.end()
    return
  }
  if (rel.endsWith('/')) rel += 'index.html'
  let file = path.join(DIST, path.normalize(rel))
  if (!file.startsWith(DIST + path.sep)) {
    res.writeHead(400)
    res.end()
    return
  }
  if (rel.includes('\0')) { res.writeHead(400); res.end(); return }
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
  const stream = fs.createReadStream(file)
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    res.end()
    return
  }
  try {
    serveStatic(req, res)
  } catch {
    if (!res.headersSent) res.writeHead(400)
    res.end()
  }
})

const wss = new WebSocketServer({ noServer: true, maxPayload: 20 * 1024 * 1024 })

server.on('upgrade', (req, socket, head) => {
  let reason
  try {
    reason = checkUpgrade(req, token, PORT)
  } catch {
    reason = 'bad request'
  }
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
  // The token is not printed here. start.sh prints the link from the token file.
  console.log(`cc-gui is running on ${ORIGIN}. The link with the token is printed by scripts/start.sh, and the token is in ~/.config/cc-gui/token.`)
  if (usingFallback()) console.log('Running in fallback mode with claude -p. Approvals in the app are off.')
})

server.on('error', err => {
  if (err.code === 'EADDRINUSE') console.error(`Port ${PORT} is in use. Stop the other server with: tmux kill-session -t cc-gui`)
  else console.error(err.message)
  process.exit(1)
})
