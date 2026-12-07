import { useEffect, useRef, useState } from 'preact/hooks'
import { call, makeFolder, renameFolder, deleteFolder } from '../store.js'
import { Sheet } from './Sheet.jsx'
import { Button } from './Button.jsx'
import { Row } from './Row.jsx'
import { Field } from './Field.jsx'
import { MiddleText } from './MiddleText.jsx'
import { homeShort, baseName } from '../util.js'

// Browse the phone's folders through the server, make or delete one, and pick one to work in.
export function FolderPicker ({ start, onPick, onClose }) {
  const [dir, setDir] = useState(null)
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState(false)
  const [action, setAction] = useState(null) // 'new' | 'rename' | 'delete'
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const nameInput = useRef(null)

  const load = async (p, h = hidden) => {
    setError('')
    setAction(null)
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
  useEffect(() => { if ((action === 'new' || action === 'rename') && nameInput.current) nameInput.current.focus() }, [action])

  const startAction = a => {
    if (action === a) { setAction(null); return }
    setName(a === 'rename' ? baseName(dir.path) : '')
    setAction(a)
  }

  const submitName = async e => {
    e.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      const done = action === 'rename' ? await renameFolder(dir.path, name) : await makeFolder(dir.path, name)
      setName('')
      await load(done.path)
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  const remove = async () => {
    setBusy(true)
    setError('')
    try {
      const gone = await deleteFolder(dir.path)
      await load(gone.parent)
    } catch (err) {
      setError(err.message)
      setAction(null)
    }
    setBusy(false)
  }

  const footer = action === 'delete'
    ? (
      <div class="picker-confirm">
        <p>Delete <strong>{baseName(dir.path)}</strong> and everything in it? This can't be undone.</p>
        <div class="picker-actions">
          <Button kind="quiet" icon="x" onClick={() => setAction(null)}>Cancel</Button>
          <Button kind="danger" icon="trash" disabled={busy} onClick={remove}>Delete folder</Button>
        </div>
      </div>
      )
    : <Button kind="primary" icon="folderOpen" disabled={!dir} onClick={() => onPick(dir.path)}>Open this folder</Button>

  return (
    <Sheet
      title="Pick a folder"
      meta={dir ? <MiddleText text={homeShort(dir.path)} /> : 'Loading'}
      onClose={onClose}
      footer={footer}
    >
      {error && <p class="msg-error" role="alert">{error}</p>}
      {dir && action !== 'delete' && (
        <div class="picker-actions">
          <Button kind="quiet" small icon="folderPlus" aria-expanded={action === 'new'} onClick={() => startAction('new')}>New folder</Button>
          {dir.parent && <Button kind="quiet" small icon="pencil" aria-expanded={action === 'rename'} onClick={() => startAction('rename')}>Rename</Button>}
          {dir.parent && <Button kind="quiet" small icon="trash" onClick={() => setAction('delete')}>Delete</Button>}
        </div>
      )}
      {(action === 'new' || action === 'rename') && (
        <form class="picker-new" onSubmit={submitName}>
          <Field id="folder-name" label={action === 'rename' ? `New name for ${baseName(dir.path)}` : `New folder in ${baseName(dir.path) || '/'}`} inputRef={nameInput} value={name} onInput={e => setName(e.currentTarget.value)} autocapitalize="off" autocomplete="off" spellcheck={false} />
          <Button kind="primary" small icon={action === 'rename' ? 'check' : 'plus'} type="submit" disabled={!name.trim() || busy}>{action === 'rename' ? 'Rename' : 'Create'}</Button>
        </form>
      )}
      <ul class="list">
        {dir && dir.parent && (
          <li><Row title="Up one folder" sub={<MiddleText text={homeShort(dir.parent)} />} onClick={() => load(dir.parent)} /></li>
        )}
        {dir && dir.folders.map(f => (
          <li key={f.path}><Row title={f.name} end="›" onClick={() => load(f.path)} /></li>
        ))}
      </ul>
      {dir && dir.folders.length === 0 && <p class="empty">No folders in here.</p>}
      <Button kind="quiet" icon={hidden ? 'eyeOff' : 'eye'} onClick={() => { const h = !hidden; setHidden(h); if (dir) load(dir.path, h) }}>{hidden ? 'Hide hidden folders' : 'Show hidden folders'}</Button>
    </Sheet>
  )
}
