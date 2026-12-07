import { useEffect, useRef, useState } from 'preact/hooks'
import { middle } from '../util.js'

// Shortens long text in the middle so the end of a path stays visible.
export function MiddleText ({ text, class: cls = '' }) {
  const ref = useRef(null)
  const [max, setMax] = useState(40)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const size = parseFloat(getComputedStyle(el).fontSize) || 13
      setMax(Math.max(8, Math.floor(el.clientWidth / (size * 0.56))))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return <span ref={ref} class={'middle ' + cls} title={text}>{middle(text, max)}</span>
}
