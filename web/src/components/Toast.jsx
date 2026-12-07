import { set, state, useStore } from '../store.js'

let timer = null

// Shows a short line above the prompt dock for 1.6 s. One toast at a time; a new one replaces the old.
export function toast (text, tone = '') {
  clearTimeout(timer)
  set({ toast: { text, tone, id: (state.toast?.id || 0) + 1 } })
  timer = setTimeout(() => set({ toast: null }), 1600)
}

export function Toast () {
  const { toast: t } = useStore()
  return (
    <div class="toast-slot" role="status" aria-live="polite">
      {t && <div key={t.id} class={'toast' + (t.tone ? ' st-' + t.tone : '')}>{t.text}</div>}
    </div>
  )
}
