// Diffs for shell commands. Claude Code reports what Edit and Write change, but a Bash command
// can change files too. Before a command runs, this records the working tree of each git repo the
// command works in, and afterwards it diffs the tree against that record.
//
// A record is a git tree written through a throwaway copy of the index, so the real index and
// staging area are never touched. Untracked files count too, but ignored ones don't.
// If two chats change the same repo at once, a command's diff can include the other chat's changes.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const HOME = os.homedir()
const SNAP_TIMEOUT = 5000
const MAX_LINES = 400
const MAX_REPOS = 3
const PATCH_DIR = path.join(HOME, '.cache', 'cc-gui', 'patches')

const before = new Map() // tool use id -> [{ repo, tree }]
const slow = new Set() // repos that took too long once. They are skipped from then on.

function git (args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { timeout: SNAP_TIMEOUT, maxBuffer: 8 * 1024 * 1024, ...opts }, (err, out) => {
      if (err) reject(err)
      else resolve(String(out))
    })
  })
}

// Folders the command works in: the turn's folder, plus any cd, pushd or git -C target.
function folders (command, cwd) {
  const out = [cwd]
  const re = /(?:^|[;&|(\s])(?:cd|pushd)\s+("[^"]+"|'[^']+'|[^\s;&|)]+)|\bgit\s+-C\s+("[^"]+"|'[^']+'|[^\s;&|)]+)/g
  let m
  while ((m = re.exec(String(command || '')))) {
    let p = (m[1] || m[2]).replace(/^["']|["']$/g, '')
    if (p === '~' || p.startsWith('~/')) p = HOME + p.slice(1)
    if (p.includes('$') || p === '-') continue
    out.push(path.resolve(cwd, p))
  }
  return [...new Set(out)]
}

async function repoOf (dir) {
  try {
    const top = (await git(['rev-parse', '--show-toplevel'], { cwd: dir })).trim()
    // A repo at home or / would mean hashing everything in it on every command.
    if (!top || top === HOME || top === '/' || slow.has(top)) return null
    return top
  } catch {
    return null
  }
}

async function snapshot (repo) {
  const tmp = path.join(os.tmpdir(), `cc-gui-index-${process.pid}-${Math.random().toString(36).slice(2)}`)
  try {
    // Start from the real index, so git only rehashes files whose size or time changed.
    const real = path.resolve(repo, (await git(['rev-parse', '--git-path', 'index'], { cwd: repo })).trim())
    try { fs.copyFileSync(real, tmp) } catch {}
    const env = { ...process.env, GIT_INDEX_FILE: tmp, GIT_OPTIONAL_LOCKS: '0' }
    await git(['add', '-A', '--', '.'], { cwd: repo, env })
    return (await git(['write-tree'], { cwd: repo, env })).trim()
  } catch (err) {
    if (err.killed) slow.add(repo)
    return null
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}

// Called before a Bash command runs.
export async function beforeCommand (id, command, cwd) {
  try {
    const repos = [...new Set((await Promise.all(folders(command, cwd).map(repoOf))).filter(Boolean))].slice(0, MAX_REPOS)
    const snaps = []
    for (const repo of repos) {
      const tree = await snapshot(repo)
      if (tree) snaps.push({ repo, tree })
    }
    if (snaps.length) before.set(id, snaps)
  } catch {}
}

// Called after the command. Resolves to a unified diff, or null when nothing changed.
export async function afterCommand (id) {
  const snaps = before.get(id)
  before.delete(id)
  if (!snaps) return null
  const parts = []
  for (const { repo, tree } of snaps) {
    const now = await snapshot(repo)
    if (!now || now === tree) continue
    try {
      let d = await git(['diff', '--no-color', '--no-ext-diff', '-M', tree, now], { cwd: repo })
      // With more than one repo, name files from home so they can be told apart.
      if (snaps.length > 1) {
        const pre = path.relative(HOME, repo)
        d = d.replace(/^(--- a\/|\+\+\+ b\/)/gm, `$1${pre}/`)
      }
      parts.push(d)
    } catch {}
  }
  const patch = parts.join('')
  if (!patch.trim()) return null
  const lines = patch.split('\n')
  return lines.length > MAX_LINES ? lines.slice(0, MAX_LINES).join('\n') + '\n' : patch
}

// Command diffs are not in Claude Code's own session files, so they are kept here to show
// again when an old chat is opened.
export function savePatch (sessionId, id, patch) {
  if (!/^[\w-]+$/.test(String(sessionId || ''))) return
  try {
    fs.mkdirSync(PATCH_DIR, { recursive: true })
    fs.appendFileSync(path.join(PATCH_DIR, sessionId + '.jsonl'), JSON.stringify({ id, patch }) + '\n')
  } catch {}
}

export function loadPatches (sessionId) {
  const out = new Map()
  if (!/^[\w-]+$/.test(String(sessionId || ''))) return out
  try {
    for (const line of fs.readFileSync(path.join(PATCH_DIR, sessionId + '.jsonl'), 'utf8').split('\n')) {
      if (!line) continue
      try {
        const r = JSON.parse(line)
        out.set(r.id, r.patch)
      } catch {}
    }
  } catch {}
  return out
}
