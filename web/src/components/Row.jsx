import { useRef } from 'preact/hooks'
import { Icon } from './Icon.jsx'

// A full-width tappable row. onLongPress fires after 500 ms of holding still.
export function Row ({ title, sub, end, icon, onClick, onLongPress, clamp, label }) {
  const timer = useRef(null)
  const longFired = useRef(false)
  const start = () => {
    if (!onLongPress) return
    longFired.current = false
    timer.current = setTimeout(() => {
      longFired.current = true
      if (navigator.vibrate) navigator.vibrate(20)
      onLongPress()
    }, 500)
  }
  const cancel = () => clearTimeout(timer.current)
  return (
    <button
      type="button"
      class="row"
      aria-label={label}
      onClick={e => { if (longFired.current) { e.preventDefault(); return } onClick && onClick(e) }}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onContextMenu={e => { if (onLongPress) e.preventDefault() }}
    >
      {icon && <span class="row-icon"><Icon name={icon} /></span>}
      <span class="row-main">
        <span class={'row-title' + (clamp ? ' clamp' : '')}>{title}</span>
        {sub && <span class="meta">{sub}</span>}
      </span>
      {end && <span class="row-end">{end}</span>}
    </button>
  )
}
