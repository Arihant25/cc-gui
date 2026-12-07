// adb status, live screen capture and screen actions taken from Claude's tool calls.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'

const POLL_MS = 10000
const FRAME_MS = 500
const SLOW_MS = 2000

function run (args, { timeout = 8000, binary = false } = {}) {
  return new Promise(resolve => {
    const child = spawn('adb', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const out = []
    let err = ''
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout)
    child.stdout.on('data', d => out.push(d))
    child.stderr.on('data', d => { err += d })
    child.on('error', e => { clearTimeout(timer); resolve({ code: -1, out: Buffer.alloc(0), err: e.message }) })
    child.on('close', code => {
      clearTimeout(timer)
      const buf = Buffer.concat(out)
      resolve({ code, out: binary ? buf : buf.toString('utf8'), err })
    })
  })
}

export function createAdb ({ getSerial, onStatus, onFrame, onSlow }) {
  let status = { connected: false, serial: null, devices: [], size: null, checkedAt: 0, error: null }
  let sizeFor = null
  const viewers = new Set()
  let capturing = false
  let lastHash = null

  async function poll () {
    const r = await run(['devices'], { timeout: 5000 })
    const devices = []
    if (r.code === 0) {
      for (const line of String(r.out).split('\n').slice(1)) {
        const [serial, state] = line.trim().split(/\s+/)
        if (serial && state) devices.push({ serial, state })
      }
    }
    const ready = devices.filter(d => d.state === 'device')
    const wanted = getSerial()
    const pick = ready.find(d => d.serial === wanted) || ready.find(d => d.serial.startsWith('127.0.0.1:')) || ready.find(d => d.serial.startsWith('localhost:')) || ready[0]
    const next = {
      connected: !!pick,
      serial: pick ? pick.serial : null,
      devices,
      size: status.size,
      checkedAt: Date.now(),
      error: r.code === 0 ? null : (r.err.trim() || 'adb did not run. Install it with apt install adb.')
    }
    if (pick && sizeFor !== pick.serial) {
      // Read the device size once per device.
      const w = await run(['-s', pick.serial, 'shell', 'wm', 'size'], { timeout: 5000 })
      const m = /(?:Override|Physical) size:\s*(\d+)x(\d+)/.exec(String(w.out).split('\n').reverse().join('\n'))
      if (m) {
        next.size = { width: +m[1], height: +m[2] }
        sizeFor = pick.serial
      }
    }
    if (!pick) sizeFor = null
    const changed = JSON.stringify({ ...status, checkedAt: 0 }) !== JSON.stringify({ ...next, checkedAt: 0 })
    status = next
    if (changed) onStatus(status)
    return status
  }

  async function captureLoop () {
    if (capturing) return
    capturing = true
    lastHash = null
    while (viewers.size > 0) {
      const started = Date.now()
      if (!status.connected) {
        await sleep(1000)
        continue
      }
      const r = await run(['-s', status.serial, 'exec-out', 'screencap', '-p'], { timeout: 10000, binary: true })
      const took = Date.now() - started
      if (took > SLOW_MS) onSlow(took)
      if (r.code === 0 && r.out.length > 100 && r.out[0] === 0x89) {
        const hash = crypto.createHash('sha1').update(r.out).digest('hex')
        if (hash !== lastHash) {
          lastHash = hash
          onFrame(r.out, viewers, took)
        }
      }
      const wait = FRAME_MS - (Date.now() - started)
      if (wait > 0) await sleep(wait)
    }
    capturing = false
  }

  const timer = setInterval(poll, POLL_MS)
  timer.unref()
  poll()

  return {
    status: () => status,
    poll,
    // Run a shell command on the connected device. Returns its output, or null.
    async shell (cmd) {
      if (!status.connected) return null
      const r = await run(['-s', status.serial, 'shell', cmd], { timeout: 5000 })
      return r && r.code === 0 ? String(r.out) : null
    },
    async retry () {
      // Try to reconnect to the last loopback device, then check again.
      const last = status.serial || (status.devices[0] && status.devices[0].serial) || getSerial()
      if (last && /:\d+$/.test(last)) await run(['connect', last], { timeout: 6000 })
      return poll()
    },
    watch (ws) {
      viewers.add(ws)
      lastHash = null
      captureLoop()
    },
    unwatch (ws) {
      viewers.delete(ws)
    }
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

// ---- Screen actions from tool calls

const num = v => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(+v) ? +v : null)

function swipeFromDirection (dir, x, y, distance, size) {
  const w = size ? size.width : 1080
  const h = size ? size.height : 2400
  const cx = x ?? w / 2
  const cy = y ?? h / 2
  const d = distance ?? Math.round((dir === 'left' || dir === 'right' ? w : h) * 0.3)
  const half = d / 2
  switch (dir) {
    case 'up': return { x: cx, y: cy + half, x2: cx, y2: cy - half }
    case 'down': return { x: cx, y: cy - half, x2: cx, y2: cy + half }
    case 'left': return { x: cx + half, y: cy, x2: cx - half, y2: cy }
    case 'right': return { x: cx - half, y: cy, x2: cx + half, y2: cy }
  }
  return null
}

function fromMcp (tool, input, size) {
  const t = tool.split('__').slice(2).join('__')
  const i = input || {}
  const x = num(i.x)
  const y = num(i.y)
  if (/click|tap/.test(t) && !/double/.test(t) && x != null && y != null) return [{ kind: 'tap', x, y }]
  if (/double_tap/.test(t) && x != null && y != null) return [{ kind: 'tap', x, y }, { kind: 'tap', x, y }]
  if (/long_press/.test(t) && x != null && y != null) return [{ kind: 'long_press', x, y }]
  if (/swipe|drag|scroll/.test(t)) {
    const sx = num(i.startX ?? i.fromX ?? i.x1 ?? i.x)
    const sy = num(i.startY ?? i.fromY ?? i.y1 ?? i.y)
    const ex = num(i.endX ?? i.toX ?? i.x2)
    const ey = num(i.endY ?? i.toY ?? i.y2)
    if (sx != null && sy != null && ex != null && ey != null) return [{ kind: 'swipe', x: sx, y: sy, x2: ex, y2: ey }]
    if (i.direction) {
      const s = swipeFromDirection(String(i.direction).toLowerCase(), sx, sy, num(i.distance), size)
      if (s) return [{ kind: 'swipe', direction: String(i.direction).toLowerCase(), ...s }]
    }
  }
  if (/type|input_text|send_keys/.test(t) && typeof i.text === 'string') return [{ kind: 'type', text: i.text }]
  if (/batch/.test(t) && Array.isArray(i.commands)) {
    const out = []
    for (const c of i.commands) {
      const name = c.tool || c.name || c.command || ''
      out.push(...fromMcp('mcp__x__' + name, c.arguments || c.args || c.params || c, size))
    }
    return out
  }
  return []
}

function fromBash (command, size) {
  const out = []
  const re = /input\s+(?:(?:touchscreen|swipe-|-d\s+\d+)\s+)*(tap|swipe|text|draganddrop)\s+([^;&|\n]*)/g
  let m
  while ((m = re.exec(command))) {
    const kind = m[1]
    const args = m[2].trim().split(/\s+/)
    if (kind === 'tap' && args.length >= 2) {
      out.push({ kind: 'tap', x: num(args[0]), y: num(args[1]) })
    } else if ((kind === 'swipe' || kind === 'draganddrop') && args.length >= 4) {
      const [x, y, x2, y2, ms] = args.map(num)
      const still = Math.abs(x - x2) < 10 && Math.abs(y - y2) < 10
      if (still && ms && ms >= 400) out.push({ kind: 'long_press', x, y })
      else out.push({ kind: 'swipe', x, y, x2, y2 })
    } else if (kind === 'text') {
      out.push({ kind: 'type', text: m[2].trim().replace(/^['"]|['"]$/g, '').replace(/%s/g, ' ') })
    }
  }
  return out.filter(a => a.kind === 'type' || (a.x != null && a.y != null))
}

export function screenActions (tool, input, size) {
  if (tool === 'Bash') {
    const cmd = String((input && input.command) || '')
    return /\badb\b|\binput\s+(tap|swipe|text)/.test(cmd) ? fromBash(cmd, size) : []
  }
  if (tool.startsWith('mcp__')) return fromMcp(tool, input, size)
  return []
}
