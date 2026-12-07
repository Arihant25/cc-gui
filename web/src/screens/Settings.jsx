import { useEffect, useState } from 'preact/hooks'
import { call, go, useStore, saveSnippets } from '../store.js'
import { Row } from '../components/Row.jsx'
import { Sheet } from '../components/Sheet.jsx'
import { Header } from '../components/Header.jsx'
import { Field } from '../components/Field.jsx'
import { Button } from '../components/Button.jsx'
import { Icon } from '../components/Icon.jsx'
import { ConnBanner } from '../components/Banner.jsx'
import { getTheme, setTheme } from '../theme.js'

export function Settings () {
  const s = useStore()
  const [cfg, setCfg] = useState(null)
  const [roots, setRoots] = useState('')
  const [model, setModel] = useState('')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    if (s.conn !== 'open') return
    call('config_get').then(c => {
      setCfg(c)
      setRoots(c.roots.join('\n'))
      setModel(c.model || '')
    }, e => setMsg(e.message))
  }, [s.conn])

  const save = async e => {
    e.preventDefault()
    try {
      const c = await call('config_set', { roots: roots.split('\n').map(x => x.trim()).filter(Boolean), model: model.trim() })
      setCfg(c)
      setMsg('Settings saved.')
    } catch (err) {
      setMsg('Settings were not saved. ' + err.message)
    }
  }

  return (
    <div class="screen">
      <Header title="Settings" onBack={() => go(s.chat.cwd ? 'chat' : 'projects')} />
      <ConnBanner />
      <div class="scroll">
        <Appearance />
        {cfg && (
          <form class="pad stack" onSubmit={save}>
            <Field id="roots" label="Project folders, one per line" multiline rows={3} value={roots} onInput={e => setRoots(e.currentTarget.value)} autocapitalize="off" spellcheck={false} />
            <Field id="model" label="Default model (empty uses Claude Code's default)" value={model} onInput={e => setModel(e.currentTarget.value)} autocapitalize="off" spellcheck={false} />
            <Button kind="primary" icon="save" type="submit">Save settings</Button>
            {msg && <p class="secondary" role="status">{msg}</p>}
            <p class="meta">
              Server port {cfg.port}. {cfg.fallback ? 'Turns run through claude -p because the Agent SDK did not load, so approvals in the app are off.' : 'Turns run through the Agent SDK.'}
            </p>
          </form>
        )}
        {cfg && <Snippets />}
        {cfg && <Restart />}
      </div>
    </div>
  )
}

// Restarts the server with the code on disk, for example after an update. With a turn running,
// the server waits until it ends.
function Restart () {
  const [msg, setMsg] = useState('')
  const restart = async () => {
    try {
      const r = await call('restart')
      setMsg(r.restarting ? 'Restarting. The app reconnects in a few seconds.' : 'The server restarts when the running turn ends.')
    } catch (err) {
      setMsg('The server did not restart. ' + err.message)
    }
  }
  return (
    <section class="pad stack" aria-labelledby="server-h">
      <h2 id="server-h" class="section-label">Server</h2>
      <p class="meta">Restart the server after updating cc-gui. If Claude is working, it waits until the turn ends.</p>
      <Button kind="plain" icon="power" onClick={restart}>Restart server</Button>
      {msg && <p class="secondary" role="status">{msg}</p>}
    </section>
  )
}

const THEMES = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]
const THEME_ICON = { system: 'auto', light: 'sun', dark: 'moon' }

function Appearance () {
  const [theme, set] = useState(getTheme())
  return (
    <div class="pad stack">
      <h2 id="theme-h">Theme</h2>
      <div class="segmented" role="radiogroup" aria-labelledby="theme-h">
        {THEMES.map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={theme === v} class={'seg' + (theme === v ? ' on' : '')} onClick={() => { setTheme(v); set(v) }}><Icon name={THEME_ICON[v]} size={16} />{label}</button>
        ))}
      </div>
      <p class="meta">System follows your phone's light or dark setting.</p>
    </div>
  )
}

function Snippets () {
  const s = useStore()
  const [edit, setEdit] = useState(null) // { index, name, text }
  const [err, setErr] = useState('')
  const list = s.snippets
  const save = async () => {
    const next = list.slice()
    const item = { name: edit.name.trim(), text: edit.text.trim() }
    if (!item.name || !item.text) { setErr('A snippet needs a name and a text.'); return }
    if (edit.index == null) next.push(item)
    else next[edit.index] = item
    try { await saveSnippets(next); setEdit(null); setErr('') } catch (e) { setErr(e.message) }
  }
  const remove = async () => {
    try { await saveSnippets(list.filter((_, i) => i !== edit.index)); setEdit(null) } catch (e) { setErr(e.message) }
  }
  return (
    <section class="stack" aria-labelledby="snip-h">
      <h2 id="snip-h" class="section-label">Snippets</h2>
      <p class="meta pad-x">Snippets show as chips above the prompt. Tap a chip to put its text in the prompt.</p>
      <ul class="list">
        {list.map((x, i) => (
          <li key={i}><Row title={x.name} sub={x.text} onClick={() => setEdit({ index: i, name: x.name, text: x.text })} label={`Edit snippet ${x.name}`} /></li>
        ))}
        <li><Row title="Add snippet" onClick={() => setEdit({ index: null, name: '', text: '' })} /></li>
      </ul>
      {edit && (
        <Sheet title={edit.index == null ? 'Add snippet' : 'Edit snippet'} onClose={() => setEdit(null)} footer={
          <>
            <Button kind="primary" block icon="save" onClick={save}>Save snippet</Button>
            {edit.index != null && <Button kind="danger" block icon="trash" onClick={remove}>Delete snippet</Button>}
          </>
        }>
          <Field id="snip-name" label="Name on the chip" value={edit.name} onInput={e => setEdit({ ...edit, name: e.currentTarget.value })} />
          <Field id="snip-text" label="Text or slash command" multiline rows={4} value={edit.text} onInput={e => setEdit({ ...edit, text: e.currentTarget.value })} />
          {err && <p class="msg-error" role="alert">{err}</p>}
        </Sheet>
      )}
    </section>
  )
}
