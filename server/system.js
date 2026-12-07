// CPU and RAM use for the chat screen, and the memory cc-gui itself uses. Inside proot, /proc/stat is a frozen copy, so CPU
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

// Memory used by the server and everything it started, such as Claude Code, in MB. Android
// keeps the phone's RAM nearly full on purpose, so this shows what cc-gui itself takes.
function readOwn () {
  try {
    const kids = new Map()
    const rss = new Map()
    for (const d of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(d)) continue
      try {
        const st = fs.readFileSync(`/proc/${d}/status`, 'utf8')
        const ppid = /PPid:\s+(\d+)/.exec(st)
        const vm = /VmRSS:\s+(\d+)/.exec(st)
        if (vm) rss.set(d, Number(vm[1]))
        if (ppid) {
          if (!kids.has(ppid[1])) kids.set(ppid[1], [])
          kids.get(ppid[1]).push(d)
        }
      } catch {}
    }
    let kb = 0
    const todo = [String(process.pid)]
    const seen = new Set()
    while (todo.length) {
      const p = todo.pop()
      if (seen.has(p)) continue
      seen.add(p)
      kb += rss.get(p) || 0
      todo.push(...(kids.get(p) || []))
    }
    return Math.round(kb / 1024)
  } catch {
    return null
  }
}

// shell(cmd) runs a command on the device and resolves to its output or null.
// active() says whether anyone is watching, so the phone is not polled for nothing.
export function createSystem ({ shell, active, onChange }) {
  let last = null
  let stats = { cpu: null, ram: null, own: null, at: 0 }

  async function sample () {
    if (!active()) { last = null; return }
    let cpu = null
    const now = parseCpu(await shell('head -1 /proc/stat'))
    if (now && last && now.total > last.total) {
      cpu = Math.round((1 - (now.idle - last.idle) / (now.total - last.total)) * 100)
      cpu = Math.max(0, Math.min(100, cpu))
    }
    last = now
    stats = { cpu, ram: readRam(), own: readOwn(), at: Date.now() }
    onChange(stats)
  }

  const timer = setInterval(() => { sample().catch(() => {}) }, INTERVAL_MS)
  timer.unref()

  return { get: () => stats, sample }
}
