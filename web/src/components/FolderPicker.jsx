import { useEffect, useState } from 'preact/hooks'
import { call } from '../store.js'
import { Sheet } from './Sheet.jsx'
import { Button } from './Button.jsx'
import { Row } from './Row.jsx'
import { MiddleText } from './MiddleText.jsx'
import { homeShort } from '../util.js'

// Browse the phone's folders through the server and pick one to work in.
export function FolderPicker ({ start, onPick, onClose }) {
  const [dir, setDir] = useState(null)
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState(false)

  const load = async (p, h = hidden) => {
    setError('')
    try {
      setDir(await call('folders', { path: p, hidden: h }))
    } catch (e) {
      setError(e.message)
      // With nothing loaded there is no way to move, so fall back to the home folder.
      if (!dir && p !== '~') {
        try { setDir(await call('folders', { path: '~', hidden: h })) } catch {}
      }
    }
  }

  useEffect(() => { load(start || '~') }, [])

  return (
    <Sheet
      title="Pick a folder"
      meta={dir ? <MiddleText text={homeShort(dir.path)} /> : 'Loading'}
      onClose={onClose}
      footer={<Button kind="primary" disabled={!dir} onClick={() => onPick(dir.path)}>Open this folder</Button>}
    >
      {error && <p class="msg-error" role="alert">{error}</p>}
      <ul class="list">
        {dir && dir.parent && (
          <li><Row title="Up one folder" sub={<MiddleText text={homeShort(dir.parent)} />} onClick={() => load(dir.parent)} /></li>
        )}
        {dir && dir.folders.map(f => (
          <li key={f.path}><Row title={f.name} end="›" onClick={() => load(f.path)} /></li>
        ))}
      </ul>
      {dir && dir.folders.length === 0 && <p class="empty">No folders in here.</p>}
      <Button kind="quiet" onClick={() => { const h = !hidden; setHidden(h); if (dir) load(dir.path, h) }}>{hidden ? 'Hide hidden folders' : 'Show hidden folders'}</Button>
    </Sheet>
  )
}
