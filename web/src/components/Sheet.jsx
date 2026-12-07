import { useEffect, useRef, useState } from 'preact/hooks'
import { Button } from './Button.jsx'

// Bottom sheet. Pass onClose to allow closing with the backdrop, Escape and the Close button.
export function Sheet ({ title, onClose: close, children, footer, meta }) {
  const ref = useRef(null)
  const [closing, setClosing] = useState(false)
  // Slide down first, then let the parent remove the sheet. With reduced motion there is no
  // animation, so close at once.
  const onClose = close && (() => {
    if (closing) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { close(); return }
    setClosing(true)
    setTimeout(close, 200)
  })
  useEffect(() => {
    const prev = document.activeElement
    // Focus the title, not a button, so a stray Enter or Space cannot approve anything.
    const head = ref.current && ref.current.querySelector('.sheet-head h2')
    if (head) head.focus({ preventScroll: true })
    const onKey = e => { if (e.key === 'Escape' && onClose) onClose() }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (prev && prev.focus) prev.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div class={'scrim' + (closing ? ' closing' : '')} onClick={e => { if (e.target === e.currentTarget && onClose) onClose() }}>
      <section class="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div class="sheet-head">
          <div class="row-main">
            <h2 tabindex="-1">{title}</h2>
            {meta && <span class="meta">{meta}</span>}
          </div>
          {onClose && <Button kind="quiet" icon="close" iconOnly onClick={onClose}>Close</Button>}
        </div>
        <div class="sheet-body">{children}</div>
        {footer && <div class="sheet-foot">{footer}</div>}
      </section>
    </div>
  )
}
