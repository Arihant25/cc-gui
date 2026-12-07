// Long press on an icon-only button shows its name in a small label above it. Phones don't show
// title tooltips, so this draws its own. The tap that ends a long press does not click.
const HOLD_MS = 450
const SHOW_MS = 1600
let el = null
let hideTimer = null

function show (target, text) {
  if (!el) {
    el = document.createElement('div')
    el.className = 'tip'
    el.setAttribute('aria-hidden', 'true')
    document.body.appendChild(el)
  }
  el.textContent = text
  el.classList.add('on')
  const r = target.getBoundingClientRect()
  const w = el.offsetWidth
  const h = el.offsetHeight
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8)
  // Above the button, or below it when there is no room, as in the header.
  const top = r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8
  el.style.left = left + 'px'
  el.style.top = top + 'px'
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => el.classList.remove('on'), SHOW_MS)
}

// Props to spread on a button.
export function tipProps (text) {
  let timer = null
  let fired = false
  const cancel = () => clearTimeout(timer)
  return {
    onPointerDown: e => {
      fired = false
      const t = e.currentTarget
      timer = setTimeout(() => {
        fired = true
        if (navigator.vibrate) navigator.vibrate(15)
        show(t, text)
      }, HOLD_MS)
    },
    onPointerUp: cancel,
    onPointerLeave: cancel,
    onPointerCancel: cancel,
    onContextMenu: e => e.preventDefault(),
    onClickCapture: e => {
      if (fired) { fired = false; e.preventDefault(); e.stopImmediatePropagation() }
    }
  }
}
