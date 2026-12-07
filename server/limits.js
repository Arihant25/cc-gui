// The 5-hour and 7-day usage limits. They come from three places, and the newer reading wins:
// the account's usage, which /usage in Claude Code also shows, the JSON that Claude Code gives
// its status line, saved by scripts/statusline.py, and rate_limit_event messages during turns.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import https from 'node:https'

const CREDS = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), '.credentials.json')
const POLL_MS = 3 * 60 * 1000

// Asks Anthropic for the account's usage with Claude Code's own sign-in. The token goes only to
// api.anthropic.com. Resolves to null when there is no sign-in or the request fails.
function fetchUsage () {
  let token
  try {
    token = JSON.parse(fs.readFileSync(CREDS, 'utf8')).claudeAiOauth.accessToken
  } catch {
    return Promise.resolve(null)
  }
  if (!token) return Promise.resolve(null)
  return new Promise(resolve => {
    // IPv4 only. Inside proot, Node can stall trying IPv6 first.
    const req = https.get('https://api.anthropic.com/api/oauth/usage', {
      family: 4,
      timeout: 10000,
      headers: { Authorization: 'Bearer ' + token, 'anthropic-beta': 'oauth-2025-04-20' }
    }, res => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', d => { if (body.length < 200000) body += d })
      res.on('end', () => {
        if (res.statusCode !== 200) return resolve(null)
        try { resolve(JSON.parse(body)) } catch { resolve(null) }
      })
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
  })
}

export const STATUSLINE_FILE = path.join(os.homedir(), '.cache', 'cc-gui', 'statusline.json')

export function createLimits (onChange) {
  let limits = { fiveHour: null, sevenDay: null, updatedAt: 0 }

  function set (key, pct, resetsAt, at) {
    if (typeof pct !== 'number' || !isFinite(pct)) return false
    const cur = limits[key]
    if (cur && cur.at > at) return false
    limits[key] = { pct: Math.max(0, Math.min(100, pct)), resetsAt: resetsAt ? resetsAt * 1000 : null, at }
    limits.updatedAt = Math.max(limits.updatedAt, at)
    return true
  }

  function readFile () {
    let saved
    try {
      saved = JSON.parse(fs.readFileSync(STATUSLINE_FILE, 'utf8'))
    } catch {
      return
    }
    const rl = (saved.data && saved.data.rate_limits) || {}
    const at = saved.savedAt || 0
    let changed = false
    if (rl.five_hour) changed = set('fiveHour', rl.five_hour.used_percentage, rl.five_hour.resets_at, at) || changed
    if (rl.seven_day) changed = set('sevenDay', rl.seven_day.used_percentage, rl.seven_day.resets_at, at) || changed
    expire()
    if (changed) onChange(limits)
  }

  // A reading stays saved until Claude Code shows its status line again, which turns run by
  // this server do not do. Once a window's reset time has passed, its usage is back at 0.
  function expire () {
    const now = Date.now()
    let changed = false
    for (const key of ['fiveHour', 'sevenDay']) {
      const cur = limits[key]
      if (cur && cur.resetsAt && cur.resetsAt <= now) {
        limits[key] = { pct: 0, resetsAt: null, at: cur.resetsAt }
        changed = true
      }
    }
    return changed
  }

  let polling = false
  async function poll () {
    if (polling) return
    polling = true
    try {
      const u = await fetchUsage()
      if (!u) return
      const at = Date.now()
      let changed = false
      for (const [key, name] of [['fiveHour', 'five_hour'], ['sevenDay', 'seven_day']]) {
        const w = u[name]
        if (!w || typeof w.utilization !== 'number') continue
        const resets = w.resets_at ? Date.parse(w.resets_at) / 1000 : null
        changed = set(key, w.utilization, resets, at) || changed
      }
      if (changed) onChange(limits)
    } finally {
      polling = false
    }
  }

  fs.watchFile(STATUSLINE_FILE, { interval: 5000 }, readFile)
  readFile()
  expire()
  setInterval(() => { if (expire()) onChange(limits) }, 30000).unref()
  poll()

  return {
    get: () => limits,
    // Called while someone has the app open, and after each turn.
    poll,
    startPolling (active) {
      setInterval(() => { if (active()) poll() }, POLL_MS).unref()
    },
    // info is an SDKRateLimitInfo. utilization is a fraction from 0 to 1.
    fromSdk (info) {
      if (!info || typeof info.utilization !== 'number') return
      const key = info.rateLimitType === 'five_hour' ? 'fiveHour' : info.rateLimitType === 'seven_day' ? 'sevenDay' : null
      if (!key) return
      const pct = info.utilization <= 1 ? info.utilization * 100 : info.utilization
      if (set(key, pct, info.resetsAt, Date.now())) onChange(limits)
    }
  }
}
