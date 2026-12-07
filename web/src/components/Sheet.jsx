import { useEffect, useRef } from 'preact/hooks'
import { Button } from './Button.jsx'

// Bottom sheet. Pass onClose to allow closing with the backdrop, Escape and the Close button.
export function Sheet ({ title, onClose, children, footer, meta }) {
  const ref = useRef(null)
  useEffect(() => {
    const prev = document.activeElement
    const first = ref.current && ref.current.querySelector('button, textarea, input')
    if (first) first.focus({ preventScroll: true })
    const onKey = e => { if (e.key === 'Escape' && onClose) onClose() }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (prev && prev.focus) prev.focus({ preventScroll: true })
    }
  }, [])
  return (
    <div class="scrim" onClick={e => { if (e.target === e.currentTarget && onClose) onClose() }}>
      <section class="sheet" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div class="sheet-head">
          <div class="row-main">
            <h2>{title}</h2>
            {meta && <span class="meta">{meta}</span>}
          </div>
          {onClose && <Button kind="quiet" onClick={onClose}>Close</Button>}
        </div>
        <div class="sheet-body">{children}</div>
        {footer && <div class="sheet-foot">{footer}</div>}
      </section>
    </div>
  )
}
