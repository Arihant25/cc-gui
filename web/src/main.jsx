import { render } from 'preact'
import './tokens.css'
import './app.css'
import './motion.css'
import { App } from './app.jsx'
import { applyTheme } from './theme.js'
import { takeTokenFromUrl, connect, notifier, takeShare } from './store.js'

applyTheme()
takeTokenFromUrl()
takeShare()
connect()
render(<App />, document.getElementById('app'))

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

// Local notifications go through the service worker so they work while the app is in the background.
notifier.show = async (title, body) => {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false
  try {
    const reg = await navigator.serviceWorker.ready
    await reg.showNotification(title, { body, tag: 'cc-gui', icon: '/icon-192.png', badge: '/icon-192.png' })
    return true
  } catch {
    return false
  }
}
