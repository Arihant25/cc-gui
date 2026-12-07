// Small text helpers shared by the screens.

export const MODES = [
  { id: 'bypassPermissions', label: 'Skip approvals', help: 'Claude edits files and runs commands without asking.' },
  { id: 'default', label: 'Ask', help: 'Claude asks before each edit and command.' },
  { id: 'acceptEdits', label: 'Accept edits', help: 'File edits go through. Commands still ask.' },
  { id: 'plan', label: 'Plan', help: 'Claude reads and plans but changes nothing until you approve the plan.' }
]
export const DEFAULT_MODE = 'bypassPermissions'
export const modeLabel = id => (MODES.find(m => m.id === id) || MODES[0]).label

export const MODELS = [
  { id: '', label: 'Default' },
  { id: 'opus', label: 'Opus' },
  { id: 'sonnet', label: 'Sonnet' },
  { id: 'haiku', label: 'Haiku' },
  { id: 'fable', label: 'Fable' }
]

export function middle (s, max) {
  s = String(s || '')
  if (s.length <= max) return s
  if (max < 5) return s.slice(0, max)
  const keep = max - 1
  const head = Math.ceil(keep / 2)
  return s.slice(0, head) + '…' + s.slice(s.length - (keep - head))
}

export function homeShort (p) {
  return String(p || '').replace(/^\/root(?=\/|$)/, '~').replace(/^\/data\/data\/com\.termux\/files\/home(?=\/|$)/, '~')
}

export function baseName (p) {
  const parts = String(p || '').split('/').filter(Boolean)
  return parts[parts.length - 1] || p || ''
}

export function relPath (p, cwd) {
  p = String(p || '')
  if (cwd && p.startsWith(cwd + '/')) return p.slice(cwd.length + 1)
  return homeShort(p)
}

export function clock (ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  const ss = String(s % 60).padStart(2, '0')
  if (h) return `${h}:${String(m % 60).padStart(2, '0')}:${ss}`
  return `${m}:${ss}`
}

export function shortDate (ms) {
  const d = new Date(ms)
  const now = new Date()
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return 'Today ' + time
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'Yesterday ' + time
  const opts = { day: 'numeric', month: 'short' }
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric'
  return d.toLocaleDateString([], opts)
}

export function ago (ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000))
  if (s < 60) return s + 's ago'
  const m = Math.round(s / 60)
  if (m < 60) return m + 'm ago'
  return Math.round(m / 60) + 'h ago'
}

export function tokens (n) {
  n = n || 0
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'
  if (n >= 1e4) return Math.round(n / 1e3) + 'k'
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k'
  return String(n)
}

export function money (n) {
  n = n || 0
  return '$' + (n < 0.1 ? n.toFixed(3) : n.toFixed(2))
}

export function costLine (r) {
  return `${tokens(r.tokensIn)} in · ${tokens(r.tokensOut)} out · ${money(r.cost)} · ${(r.durationMs / 1000).toFixed(1)}s`
}

function firstLine (s, n = 80) {
  const line = String(s || '').split('\n')[0]
  return line.length > n ? line.slice(0, n - 1) + '…' : line
}

function exitInfo (item) {
  if (item.status === 'running') return ''
  if (item.status === 'stopped') return ' · stopped'
  if (!item.isError) return ' · exit 0'
  const m = /exit code (\d+)/i.exec(item.result || '')
  return m ? ` · exit ${m[1]}` : ' · failed'
}

// One-line label for a tool call, for example "Read src/app.ts" or "Ran npm test · exit 0".
export function toolLabel (item, cwd) {
  const i = item.input || {}
  const running = item.status === 'running'
  switch (item.name) {
    case 'Read': return `Read ${relPath(i.file_path, cwd)}`
    case 'Edit':
    case 'MultiEdit': return `${running ? 'Editing' : 'Edited'} ${relPath(i.file_path, cwd)}`
    case 'Write': return `${running ? 'Writing' : 'Wrote'} ${relPath(i.file_path, cwd)}`
    case 'NotebookEdit': return `Edited ${relPath(i.notebook_path, cwd)}`
    case 'Bash': return `${running ? 'Running' : 'Ran'} ${firstLine(i.command)}${exitInfo(item)}`
    case 'Grep': return `Searched for "${firstLine(i.pattern, 40)}"`
    case 'Glob': return `Listed ${firstLine(i.pattern, 60)}`
    case 'WebFetch': return `Fetched ${firstLine(i.url, 60)}`
    case 'WebSearch': return `Searched the web for "${firstLine(i.query, 40)}"`
    case 'TodoWrite': return 'Updated the task list'
    case 'Task':
    case 'Agent': return `Started an agent: ${firstLine(i.description, 50)}`
    case 'ExitPlanMode': return 'Presented a plan'
    case 'Skill': return `Loaded skill ${i.skill || ''}`
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(item.name || '')
  if (mcp) return `${mcp[2].replace(/_/g, ' ')} (${mcp[1]})`
  return item.name || 'Tool'
}

export function statusWord (item) {
  return item.status === 'running' ? 'running' : item.status === 'failed' ? 'failed' : item.status === 'stopped' ? 'stopped' : 'done'
}

export function uid () {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)
}

// A prompt sent with images ends in "Attached files:" and a list. Splits that list off, so the
// chat shows the prompt once with its images instead of the raw list.
export function splitAttached (text) {
  const m = /\n\nAttached files:\n((?:- [^\n]*(?:\n|$))+)$/.exec(String(text || ''))
  if (!m) return { text, images: [] }
  return { text: text.slice(0, m.index), images: m[1].trim().split('\n').map(l => l.slice(2).trim()).filter(Boolean) }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

// Claude Code says when a usage limit resets in UTC, for example "resets 9:40am (UTC)" or
// "resets Dec 9, 5pm (UTC)". Rewrites those times in the phone's own time zone.
export function localResetTimes (text) {
  return String(text || '').replace(/\b(resets\s+)(?:([A-Za-z]{3})\w*\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*([ap]m)\s*\(UTC\)/gi,
    (all, lead, mon, day, h, m, ap) => {
      const hour = Number(h) % 12 + (ap.toLowerCase() === 'pm' ? 12 : 0)
      const now = new Date()
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, Number(m || 0)))
      if (mon) {
        const mi = MONTHS.indexOf(mon.toLowerCase())
        if (mi < 0) return all
        d.setUTCMonth(mi, Number(day))
        if (d.getTime() < now.getTime() - 86400000) d.setUTCFullYear(d.getUTCFullYear() + 1)
      } else {
        // Without a date, take the occurrence nearest to now, so an old message keeps its day.
        const diff = d.getTime() - now.getTime()
        if (diff < -12 * 3600000) d.setUTCDate(d.getUTCDate() + 1)
        else if (diff > 12 * 3600000) d.setUTCDate(d.getUTCDate() - 1)
      }
      const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      const sameDay = d.toDateString() === now.toDateString()
      const date = sameDay ? '' : d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', '
      return lead + date + time
    })
}
