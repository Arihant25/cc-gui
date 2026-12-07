// Theme: 'system' follows the phone's setting, 'light' and 'dark' force one. Kept in localStorage.
const KEY = 'cc-gui-theme'
const BARS = { light: '#fafaf8', dark: '#050505' }

export function getTheme () {
  const t = localStorage.getItem(KEY)
  return t === 'light' || t === 'dark' ? t : 'system'
}

export function applyTheme (t = getTheme()) {
  const root = document.documentElement
  if (t === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', t)
  const dark = t === 'dark' || (t === 'system' && !window.matchMedia('(prefers-color-scheme: light)').matches)
  let meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.appendChild(meta)
  }
  meta.content = dark ? BARS.dark : BARS.light
}

export function setTheme (t) {
  if (t === 'system') localStorage.removeItem(KEY)
  else localStorage.setItem(KEY, t)
  applyTheme(t)
}

window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => applyTheme())
