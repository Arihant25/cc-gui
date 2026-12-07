import { useEffect, useState } from 'preact/hooks'
import { useStore } from '../store.js'

// Same format as the status line, for example "5h 28% (3h16m)".
export function untilReset (ms) {
  if (!ms) return ''
  const s = Math.floor((ms - Date.now()) / 1000)
  if (s <= 0) return 'now'
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d) return `${d}d${h}h`
  if (h) return `${h}h${m}m`
  return `${m}m`
}

function level (pct) {
  if (pct >= 100) return 'failed'
  if (pct >= 80) return 'waiting'
  return 'ok'
}

function Meter ({ label, value }) {
  if (!value) return null
  const pct = Math.round(value.pct)
  const lv = level(pct)
  const when = untilReset(value.resetsAt)
  const word = lv === 'failed' ? ', limit reached' : lv === 'waiting' ? ', near the limit' : ''
  return (
    <span class="limit" aria-label={`${label === '5h' ? '5-hour' : '7-day'} limit ${pct}% used${word}${when ? ', resets in ' + when : ''}`}>
      <span class="limit-label">{label}</span>
      <span class={'limit-bar lv-' + lv} aria-hidden="true"><span style={{ width: Math.min(100, pct) + '%' }} /></span>
      <span class={lv === 'ok' ? '' : 'st-' + lv}>{pct}%</span>
      {when && <span class="limit-when">({when})</span>}
    </span>
  )
}

export function Limits () {
  const s = useStore()
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick(n => n + 1), 30000)
    return () => clearInterval(t)
  }, [])
  const l = s.limits || {}
  const sys = s.system || {}
  const hasSys = sys.cpu != null || sys.ram != null
  if (!l.fiveHour && !l.sevenDay && !hasSys) return null
  return (
    <div class="limits meta">
      <Meter label="5h" value={l.fiveHour} />
      <Meter label="7d" value={l.sevenDay} />
      {hasSys && (
        <span class="limit sys" aria-label={[sys.cpu != null && `CPU ${sys.cpu}% used`, sys.ram != null && `RAM ${sys.ram}% used`, sys.own != null && `cc-gui uses ${sys.own} MB`].filter(Boolean).join(', ')}>
          {sys.cpu != null && <><span class="limit-label">CPU</span> {sys.cpu}%</>}
          {sys.cpu != null && sys.ram != null && ' · '}
          {sys.ram != null && <><span class="limit-label">RAM</span> {sys.ram}%</>}
          {sys.own != null && <> · <span class="limit-label">cc-gui</span> {sys.own} MB</>}
        </span>
      )}
    </div>
  )
}
