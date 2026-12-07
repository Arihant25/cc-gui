// Reads Claude Code's own session files in ~/.claude/projects/ for the session list and for history.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { loadPatches } from './gitsnap.js'

const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects')
const HEAD_BYTES = 256 * 1024
const cache = new Map() // file path -> { mtimeMs, info }

function readHead (file) {
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.alloc(HEAD_BYTES)
    const n = fs.readSync(fd, buf, 0, HEAD_BYTES, 0)
    return buf.subarray(0, n).toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

function parseLines (text) {
  const out = []
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      out.push(JSON.parse(line))
    } catch {} // the last line of a head read is often cut off
  }
  return out
}

// Text of a user line, or null when the line is not something a person typed.
export function promptText (l) {
  if (l.type !== 'user' || l.isMeta || l.isSidechain || !l.message) return null
  let c = l.message.content
  if (Array.isArray(c)) {
    if (c.some(b => b.type === 'tool_result')) return null
    c = c.filter(b => b.type === 'text').map(b => b.text).join('\n')
  }
  if (typeof c !== 'string') return null
  const t = c.trim()
  if (!t) return null
  if (l.origin && l.origin.kind && l.origin.kind !== 'human') return null
  if (/^<(command-|local-command|system-reminder|bash-|user-memory|task-notification)/.test(t)) return null
  if (t.startsWith('Caveat:')) return null
  return t
}

function sessionInfo (file, stat) {
  const lines = parseLines(readHead(file))
  let title = null
  let cwd = null
  for (const l of lines) {
    if (!cwd && l.cwd) cwd = l.cwd
    if (!title) title = promptText(l)
    if (title && cwd) break
  }
  if (!title) return null
  return {
    id: path.basename(file, '.jsonl'),
    title: title.slice(0, 300),
    cwd: cwd || '',
    mtime: stat.mtimeMs
  }
}

export function listSessions ({ query = '', limit = 300 } = {}) {
  let dirs = []
  try {
    dirs = fs.readdirSync(PROJECTS_DIR, { withFileTypes: true }).filter(d => d.isDirectory())
  } catch {
    return []
  }
  const all = []
  for (const d of dirs) {
    const dir = path.join(PROJECTS_DIR, d.name)
    let files = []
    try {
      files = fs.readdirSync(dir).filter(f => f.endsWith('.jsonl'))
    } catch {
      continue
    }
    for (const f of files) {
      const file = path.join(dir, f)
      let stat
      try {
        stat = fs.statSync(file)
      } catch {
        continue
      }
      const hit = cache.get(file)
      let info
      if (hit && hit.mtimeMs === stat.mtimeMs) {
        info = hit.info
      } else {
        try {
          info = sessionInfo(file, stat)
        } catch {
          info = null
        }
        cache.set(file, { mtimeMs: stat.mtimeMs, info })
      }
      if (info) all.push(info)
    }
  }
  const q = query.trim().toLowerCase()
  const hits = q ? all.filter(s => s.title.toLowerCase().includes(q)) : all
  hits.sort((a, b) => b.mtime - a.mtime)
  return hits.slice(0, limit)
}

export function findSessionFile (sessionId) {
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) return null
  let dirs = []
  try {
    dirs = fs.readdirSync(PROJECTS_DIR)
  } catch {
    return null
  }
  for (const d of dirs) {
    const file = path.join(PROJECTS_DIR, d, sessionId + '.jsonl')
    if (fs.existsSync(file)) return file
  }
  return null
}

function resultText (content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map(b => (b.type === 'text' ? b.text : b.type === 'image' ? '[image]' : '')).join('\n')
  }
  return ''
}

const MAX_RESULT = 20000

export function clip (s, n = MAX_RESULT) {
  if (typeof s !== 'string') s = String(s ?? '')
  return s.length > n ? s.slice(0, n) + `\n[${s.length - n} more characters]` : s
}

const MAX_PATCH_LINES = 400

// Claude Code saves the hunks of each edit with its result. Turns them into a unified diff, so
// reopened sessions show the same diffs as a live turn. A new file shows as all added lines.
function savedPatch (r, input) {
  if (!r || typeof r !== 'object') return null
  const file = r.filePath || (input && input.file_path) || 'file'
  let body = []
  if (Array.isArray(r.structuredPatch) && r.structuredPatch.length) {
    for (const h of r.structuredPatch) {
      if (!h || !Array.isArray(h.lines)) continue
      body.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`, ...h.lines)
    }
  } else if (r.type === 'create' && typeof r.content === 'string') {
    const lines = r.content.replace(/\n$/, '').split('\n')
    body.push(`@@ -0,0 +1,${lines.length} @@`, ...lines.map(x => '+' + x))
  }
  if (!body.length) return null
  if (body.length > MAX_PATCH_LINES) body = body.slice(0, MAX_PATCH_LINES)
  return `--- ${file}\n+++ ${file}\n` + body.join('\n')
}

// Turns a session file into the same items the chat screen shows: prompts, replies and tool rows.
export function sessionHistory (sessionId, maxItems = 400) {
  const file = findSessionFile(sessionId)
  if (!file) return null
  const lines = parseLines(fs.readFileSync(file, 'utf8'))
  const items = []
  const tools = new Map()
  let cwd = ''
  for (const l of lines) {
    if (l.cwd) cwd = l.cwd
    if (l.isSidechain) continue
    // A prompt sent while a turn ran, which Claude Code folded into that turn.
    const a = l.type === 'attachment' && l.attachment
    if (a && a.type === 'queued_command' && a.commandMode === 'prompt' && typeof a.prompt === 'string' && a.prompt.trim()) {
      items.push({ kind: 'user', text: a.prompt.trim() })
      continue
    }
    if (l.type === 'user') {
      const t = promptText(l)
      if (t) {
        items.push({ kind: 'user', text: t })
        continue
      }
      const c = l.message && l.message.content
      if (Array.isArray(c)) {
        for (const b of c) {
          if (b.type !== 'tool_result') continue
          const tool = tools.get(b.tool_use_id)
          if (tool) {
            tool.result = clip(resultText(b.content))
            if (Array.isArray(b.content) && b.content.some(x => x && x.type === 'image')) tool.image = true
            const patch = savedPatch(l.toolUseResult, tool.input)
            if (patch) tool.patch = patch
            tool.isError = !!b.is_error
            tool.status = b.is_error ? 'failed' : 'done'
          }
        }
      }
    } else if (l.type === 'assistant' && l.message && Array.isArray(l.message.content)) {
      for (const b of l.message.content) {
        if (b.type === 'text' && b.text.trim()) {
          const last = items[items.length - 1]
          if (last && last.kind === 'text') last.text += '\n\n' + b.text
          else items.push({ kind: 'text', text: b.text })
        } else if (b.type === 'tool_use') {
          const tool = { kind: 'tool', id: b.id, name: b.name, input: b.input, status: 'done' }
          tools.set(b.id, tool)
          items.push(tool)
        }
      }
    }
  }
  // Diffs of shell commands, which cc-gui keeps itself.
  const commandPatches = loadPatches(sessionId)
  for (const [id, patch] of commandPatches) {
    const tool = tools.get(id)
    if (tool && !tool.patch) tool.patch = patch
  }
  return { sessionId, cwd, items: items.slice(-maxItems), truncated: items.length > maxItems }
}
