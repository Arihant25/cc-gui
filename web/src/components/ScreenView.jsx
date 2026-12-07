import { useEffect, useRef, useState } from 'preact/hooks'
import { useStore, setScreen, call } from '../store.js'
import { Button } from './Button.jsx'
import { ago } from '../util.js'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function direction (a) {
  const dx = a.x2 - a.x
  const dy = a.y2 - a.y
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left'
  return dy > 0 ? 'down' : 'up'
}

export function actionText (a) {
  switch (a.kind) {
    case 'tap': return `Tap ${Math.round(a.x)}, ${Math.round(a.y)}`
    case 'long_press': return `Long press ${Math.round(a.x)}, ${Math.round(a.y)}`
    case 'swipe': return `Swipe ${a.direction || direction(a)}`
    case 'type': return `Type "${a.text.length > 30 ? a.text.slice(0, 29) + '…' : a.text}"`
  }
  return a.kind
}

// Where typed text is drawn: the last tap before it, or the middle of the screen.
function typePoint (a, actions, w, h) {
  const i = actions.indexOf(a)
  for (let j = i + 1; j < actions.length; j++) {
    if (actions[j].x != null) return { x: actions[j].x, y: actions[j].y }
  }
  return { x: w / 2, y: h / 2 }
}

function Mark ({ a, actions, w, h, still }) {
  const r = Math.round(w * 0.035)
  const cls = 'mark' + (still ? ' mark-still' : '')
  if (a.kind === 'tap') return <circle class={cls + ' mark-ring'} cx={a.x} cy={a.y} r={r} />
  if (a.kind === 'long_press') return <circle class={cls + ' mark-fill'} cx={a.x} cy={a.y} r={r} />
  if (a.kind === 'swipe') {
    return (
      <g class={cls}>
        <line class="mark-line" x1={a.x} y1={a.y} x2={a.x2} y2={a.y2} marker-end="url(#arrow)" />
        <circle class="mark-ring" cx={a.x} cy={a.y} r={r * 0.6} />
      </g>
    )
  }
  if (a.kind === 'type') {
    const p = typePoint(a, actions, w, h)
    const size = Math.round(w * 0.035)
    const text = a.text.length > 24 ? a.text.slice(0, 23) + '…' : a.text
    const tw = text.length * size * 0.6 + size
    const x = Math.min(Math.max(p.x - tw / 2, 4), w - tw - 4)
    const y = Math.max(p.y - size * 2.6, 4)
    return (
      <g class={cls}>
        <rect class="mark-label-bg" x={x} y={y} width={tw} height={size * 1.8} />
        <text class="mark-label" x={x + size / 2} y={y + size * 1.25} font-size={size}>{text}</text>
      </g>
    )
  }
  return null
}

export function ScreenView () {
  const s = useStore()
  const sc = s.phone
  const [natural, setNatural] = useState(null)
  const [marks, setMarks] = useState([]) // { a, key }
  const lastSeq = useRef(0)
  const [, tick] = useState(0)

  useEffect(() => {
    const t = setInterval(() => tick(n => n + 1), 1000)
    return () => clearInterval(t)
  }, [])

  const flash = a => {
    const key = Math.random()
    const life = reduced() ? 2000 : 1000
    setMarks(m => [...m, { a, key }])
    setTimeout(() => setMarks(m => m.filter(x => x.key !== key)), life)
  }

  // Draw a mark for each new action that arrives while the view is open.
  useEffect(() => {
    const fresh = s.screenActions.filter(a => a.seq > lastSeq.current && Date.now() - a.ts < 5000)
    if (s.screenActions[0]) lastSeq.current = Math.max(lastSeq.current, s.screenActions[0].seq)
    fresh.reverse().forEach(flash)
  }, [s.screenActions])

  const size = s.adb && s.adb.size
  const w = natural ? natural.w : size ? size.width : 1080
  const h = natural ? natural.h : size ? size.height : 2400
  const connected = s.adb && s.adb.connected
  const [retrying, setRetrying] = useState(false)

  let metaLine
  if (sc.slow) metaLine = <span class="st-waiting">Screen capture is slow ({(sc.slow / 1000).toFixed(1)}s per frame)</span>
  else if (sc.url) metaLine = <span>{sc.fps ? sc.fps.toFixed(1) : '0.0'} frames per second · unchanged frames are skipped</span>
  else metaLine = <span>Waiting for the first frame.</span>

  return (
    <section class={'screen-pane' + (sc.full ? ' full' : '')} aria-label="Phone screen">
      <div class="screen-bar">
        <h2 class="meta">Phone screen{s.adb && s.adb.serial ? ' · ' + s.adb.serial : ''}</h2>
        <Button kind="quiet" small icon={sc.full ? 'shrink' : 'expand'} onClick={() => setScreen({ full: !sc.full })}>{sc.full ? 'Exit full screen' : 'Full screen'}</Button>
        <Button kind="quiet" small icon="close" onClick={() => setScreen({ open: false })}>Close screen</Button>
      </div>
      {!connected
        ? (
          <div class="screen-empty">
            <p>adb is not connected. Open Wireless debugging, then run adb connect 127.0.0.1:&lt;port&gt; in Termux.</p>
            <Button kind="plain" icon="retry" disabled={retrying} onClick={async () => { setRetrying(true); try { await call('adb_retry') } catch {} setRetrying(false) }}>{retrying ? 'Checking' : 'Retry'}</Button>
          </div>
          )
        : (
          <>
            <button type="button" class="screen-frame" onClick={() => setScreen({ full: !sc.full })} aria-label={sc.full ? 'Exit full screen' : 'Show the screen full size'}>
              {sc.url && <img src={sc.url} alt="Live phone screen" onLoad={e => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />}
              <svg class="screen-marks" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
                <defs>
                  <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                    <path d="M0 0 L10 5 L0 10 z" class="mark-head" />
                  </marker>
                </defs>
                {marks.map(m => <Mark key={m.key} a={m.a} actions={s.screenActions} w={w} h={h} still={reduced()} />)}
              </svg>
            </button>
            <p class="meta screen-meta" role="status">{metaLine}</p>
          </>
          )}
      {s.screenActions.length > 0 && (
        <ul class="list screen-actions" aria-label="Last screen actions">
          {s.screenActions.map(a => (
            <li key={a.seq}>
              <button type="button" class="action-row" onClick={() => flash(a)}>
                <span>{actionText(a)}</span>
                <span class="meta">{ago(a.ts)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
