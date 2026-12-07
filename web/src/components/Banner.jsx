import { useStore, retry } from '../store.js'
import { Button } from './Button.jsx'

export function ConnBanner () {
  const s = useStore()
  if (s.conn === 'open') return null
  if (s.conn === 'connecting') return <div class="banner" role="status"><p>Connecting to the server.</p></div>
  if (s.conn === 'refused') {
    return (
      <div class="banner" role="alert">
        <p>The server refused this app because the token is missing or wrong. Open the link that scripts/start.sh prints in Termux.</p>
      </div>
    )
  }
  return (
    <div class="banner" role="alert">
      <p>Can't reach the server. Run scripts/start.sh in Termux, then tap Retry.</p>
      <Button kind="plain" small icon="retry" onClick={retry}>Retry</Button>
    </div>
  )
}
