import { useEffect, useState } from 'preact/hooks'
import { call, go, openProject, openRun, useStore } from '../store.js'
import { Header } from '../components/Header.jsx'
import { Button } from '../components/Button.jsx'
import { Field } from '../components/Field.jsx'
import { Row } from '../components/Row.jsx'
import { MiddleText } from '../components/MiddleText.jsx'
import { FolderPicker } from '../components/FolderPicker.jsx'
import { ConnBanner } from '../components/Banner.jsx'
import { homeShort, shortDate, baseName, clock, splitAttached } from '../util.js'

// Turns running now in any chat. Tapping one opens its chat.
function Running ({ runs }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <>
      <h2 class="section-label meta">Running now</h2>
      <ul class="list">
        {runs.map(r => {
          const prompt = splitAttached(r.text || '').text.trim()
          return (
            <li key={r.runId} class="running-row">
              <Row
                title={baseName(r.cwd) || r.cwd}
                sub={<span class="running-sub"><span class="running-dot" aria-hidden="true" />{r.step || 'Working'}{prompt ? ` · ${prompt}` : ''}</span>}
                end={clock(now - (r.startedAt || now))}
                onClick={() => openRun(r)}
              />
            </li>
          )
        })}
      </ul>
    </>
  )
}

export function Projects () {
  const s = useStore()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [path, setPath] = useState('')
  const [pathError, setPathError] = useState('')
  const [picking, setPicking] = useState(false)

  useEffect(() => {
    if (s.conn !== 'open') return
    call('projects').then(setData, e => setError(e.message))
  }, [s.conn])

  const openTyped = async e => {
    e.preventDefault()
    setPathError('')
    try {
      const r = await call('check_folder', { path })
      if (r.ok) openProject(r.path)
      else setPathError(`There is no folder at ${r.path}. Check the path and try again.`)
    } catch (err) {
      setPathError(err.message)
    }
  }

  return (
    <div class="screen">
      <Header title="cc-gui" sub="Pick a project">
        <Button kind="quiet" icon="list" iconOnly onClick={() => go('sessions')}>Sessions</Button>
        <Button kind="quiet" icon="gear" iconOnly onClick={() => go('settings')}>Settings</Button>
      </Header>
      <ConnBanner />
      <div class="scroll">
        <form class="pad stack" onSubmit={openTyped}>
          <div class="field-row">
            <Field id="folder" label="Open another folder" value={path} onInput={e => setPath(e.currentTarget.value)} autocomplete="off" autocapitalize="off" spellcheck={false} />
            <Button kind="plain" icon="folderOpen" type="submit" disabled={!path.trim()}>Open folder</Button>
          </div>
          {pathError && <p class="msg-error" role="alert">{pathError}</p>}
          <Button kind="plain" icon="folder" onClick={() => setPicking(true)}>Browse folders</Button>
        </form>
        {s.active.length > 0 && <Running runs={s.active} />}
        {picking && <FolderPicker start={path.trim() || '~'} onPick={p => { setPicking(false); openProject(p) }} onClose={() => setPicking(false)} />}
        <h2 class="section-label meta">Projects in {data ? data.roots.map(homeShort).join(', ') : 'your project folders'}</h2>
        {error && <p class="pad msg-error">{error}</p>}
        {data && data.projects.length === 0 && (
          <p class="empty">No folders in {data.roots.map(homeShort).join(', ')} yet. Type a path above, or make a folder there with mkdir in Termux.</p>
        )}
        <ul class="list">
          {data && data.projects.map(p => (
            <li key={p.path}>
              <Row title={p.name} sub={<MiddleText text={homeShort(p.path)} />} end={shortDate(p.mtime)} onClick={() => openProject(p.path)} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
