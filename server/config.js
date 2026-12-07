// Settings live in ~/.config/cc-gui/config.json. Missing keys fall back to the defaults below.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const CONFIG_DIR = path.join(os.homedir(), '.config', 'cc-gui')
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json')

const DEFAULTS = {
  port: 8787,
  roots: ['~/projects'],
  model: '',
  adbSerial: '',
  snippets: [
    { name: 'Status', text: 'What is the state of this project? List what changed recently.' },
    { name: '/compact', text: '/compact' },
    { name: '/cost', text: '/cost' }
  ]
}

export function expandHome (p) {
  if (!p) return p
  if (p === '~') return os.homedir()
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2))
  return p
}

export function ensureConfigDir () {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 })
}

export function loadConfig () {
  ensureConfigDir()
  let saved = {}
  try {
    saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'))
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('config.json is not valid JSON. Using defaults.')
  }
  return { ...DEFAULTS, ...saved }
}

// Only these keys can be changed from the app. The port needs a restart, so it stays file-only.
const EDITABLE = ['roots', 'model', 'adbSerial', 'snippets']

export function saveConfig (current, patch) {
  const next = { ...current }
  for (const key of EDITABLE) {
    if (key in patch) next[key] = patch[key]
  }
  if (!Array.isArray(next.roots)) next.roots = DEFAULTS.roots
  if (!Array.isArray(next.snippets)) next.snippets = []
  next.snippets = next.snippets
    .filter(s => s && typeof s.name === 'string' && typeof s.text === 'string')
    .map(s => ({ name: s.name.slice(0, 60), text: s.text.slice(0, 4000) }))
  ensureConfigDir()
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 })
  return next
}

// Running cost totals per session id, kept next to the config.
const COSTS_FILE = path.join(CONFIG_DIR, 'costs.json')

export function loadCosts () {
  try {
    return JSON.parse(fs.readFileSync(COSTS_FILE, 'utf8'))
  } catch {
    return {}
  }
}

export function addCost (costs, sessionId, r) {
  if (!sessionId) return null
  const t = costs[sessionId] || { cost: 0, tokensIn: 0, tokensOut: 0, turns: 0 }
  t.cost += r.cost || 0
  t.tokensIn += r.tokensIn || 0
  t.tokensOut += r.tokensOut || 0
  t.turns += 1
  costs[sessionId] = t
  try {
    fs.writeFileSync(COSTS_FILE, JSON.stringify(costs), { mode: 0o600 })
  } catch (err) {
    console.error('Could not save costs.json:', err.message)
  }
  return t
}
