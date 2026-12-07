// CPU and RAM use for the chat screen. Inside proot, /proc/stat is a frozen copy, so CPU
// comes from the device through adb when it is connected. /proc/meminfo is real in proot.
import fs from 'node:fs'

const INTERVAL_MS = 5000

function parseCpu (text) {
  const line = String(text || '').split('\n').find(l => l.startsWith('cpu '))
  if (!line) return null
  const n = line.trim().split(/\s+/).slice(1).map(Number)
  const idle = (n[3] || 0) + (n[4] || 0)
  const total = n.reduce((a, b) => a + (b || 0), 0)
  return { idle, total }
}

function readRam () {
  try {
    const m = fs.readFileSync('/proc/meminfo', 'utf8')
    const total = Number(/MemTotal:\s+(\d+)/.exec(m)[1])
    const avail = Number(/MemAvailable:\s+(\d+)/.exec(m)[1])
    if (!total) return null
    return Math.round((1 - avail / total) * 100)
  } catch {
    return null
  }
}

// shell(cmd) runs a command on the device and resolves to its output or null.
// active() says whether anyone is watching, so the phone is not polled for nothing.
export function createSystem ({ shell, active, onChange }) {
  let last = null
  let stats = { cpu: null, ram: null, at: 0 }

  async function sample () {
    if (!active()) { last = null; return }
    let cpu = null
    const now = parseCpu(await shell('head -1 /proc/stat'))
    if (now && last && now.total > last.total) {
      cpu = Math.round((1 - (now.idle - last.idle) / (now.total - last.total)) * 100)
      cpu = Math.max(0, Math.min(100, cpu))
    }
    last = now
    stats = { cpu, ram: readRam(), at: Date.now() }
    onChange(stats)
  }

  const timer = setInterval(() => { sample().catch(() => {}) }, INTERVAL_MS)
  timer.unref()

  return { get: () => stats, sample }
}
