// Images that tools gave Claude, such as a screenshot it read. The chat shows them under the tool
// row. Live turns save each one as it arrives. For older chats they are taken from Claude Code's
// session file the first time one is asked for. Files are kept by tool use id, so a path that
// was overwritten later still shows what Claude saw at the time.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { findSessionFile } from './sessions.js'

const DIR = path.join(os.homedir(), '.cache', 'cc-gui', 'tool-images')
const KEEP = 400
const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }
const scanned = new Set()

const safeId = id => /^[\w-]{1,100}$/.test(String(id || ''))

function file (id) {
  for (const [type, ext] of Object.entries(TYPES)) {
    const f = path.join(DIR, `${id}.${ext}`)
    if (fs.existsSync(f)) return { f, type }
  }
  return null
}

// The image blocks of a tool_result, as { type, data }.
export function imagesIn (content) {
  if (!Array.isArray(content)) return []
  return content
    .filter(b => b && b.type === 'image' && b.source && b.source.type === 'base64' && TYPES[b.source.media_type])
    .map(b => ({ type: b.source.media_type, data: b.source.data }))
}

export function saveToolImage (id, img) {
  if (!safeId(id) || !img || file(id)) return
  try {
    fs.mkdirSync(DIR, { recursive: true })
    fs.writeFileSync(path.join(DIR, `${id}.${TYPES[img.type]}`), Buffer.from(img.data, 'base64'))
    prune()
  } catch {}
}

function prune () {
  const all = fs.readdirSync(DIR).map(n => ({ n, t: fs.statSync(path.join(DIR, n)).mtimeMs }))
  if (all.length <= KEEP) return
  all.sort((a, b) => a.t - b.t)
  for (const { n } of all.slice(0, all.length - KEEP)) fs.rmSync(path.join(DIR, n), { force: true })
}

// Saves every tool image in a session file. Only lines that hold an image are parsed.
async function scanSession (sessionId) {
  if (scanned.has(sessionId)) return
  scanned.add(sessionId)
  const f = findSessionFile(sessionId)
  if (!f) return
  const rl = readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity })
  for await (const line of rl) {
    if (!line.includes('"type":"image"') || !line.includes('tool_result')) continue
    try {
      const l = JSON.parse(line)
      for (const b of (l.message && l.message.content) || []) {
        if (b.type !== 'tool_result') continue
        const [img] = imagesIn(b.content)
        if (img) saveToolImage(b.tool_use_id, img)
      }
    } catch {}
  }
}

export async function getToolImage (sessionId, id) {
  if (!safeId(id)) throw new Error('No such image.')
  let hit = file(id)
  if (!hit && sessionId) {
    await scanSession(String(sessionId))
    hit = file(id)
  }
  if (!hit) throw new Error('That image is no longer available.')
  return { type: hit.type, data: fs.readFileSync(hit.f).toString('base64') }
}
