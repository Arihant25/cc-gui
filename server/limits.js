// The 5-hour and 7-day usage limits. They come from two places, and the newer reading wins:
// the JSON that Claude Code gives its status line, saved by scripts/statusline.py,
// and rate_limit_event messages during turns run by this server.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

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

  fs.watchFile(STATUSLINE_FILE, { interval: 5000 }, readFile)
  readFile()
  expire()
  setInterval(() => { if (expire()) onChange(limits) }, 30000).unref()

  return {
    get: () => limits,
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
