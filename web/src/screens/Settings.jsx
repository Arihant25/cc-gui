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
        {s.conn === 'open' && <Accounts />}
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

// The Claude accounts Claude Code can sign in with. Tap one to switch. Adding one signs in
// through the browser and saves it, and the server switches to it.
function Accounts () {
  const [data, setData] = useState(null)
  const [msg, setMsg] = useState('')
  const [pick, setPick] = useState(null) // account whose sheet is open
  const [adding, setAdding] = useState(false)
  const load = () => call('accounts').then(setData, e => setMsg(e.message))
  useEffect(() => { load() }, [])
  if (!data) return msg ? <p class="pad secondary" role="status">{msg}</p> : null
  const label = a => a.email || a.name || 'Account'
  const sub = a => [a.org, a.plan].filter(Boolean).join(' · ')
  const act = async (method, a, done) => {
    try {
      setData(await call(method, { id: a.id }))
      setMsg(done)
      setPick(null)
    } catch (e) {
      setMsg(e.message)
      setPick(null)
    }
  }
  return (
    <section class="stack" aria-labelledby="acct-h">
      <h2 id="acct-h" class="section-label">Claude account</h2>
      <p class="meta pad-x">New turns use the account marked In use. Chats and their history stay as they are.</p>
      <ul class="list">
        {data.accounts.map(a => (
          <li key={a.id}>
            <Row icon="user" title={label(a)} sub={sub(a)} end={a.id === data.current ? <span class="meta">In use</span> : null} onClick={() => setPick(a)} label={`${label(a)}${a.id === data.current ? ', in use' : ''}`} />
          </li>
        ))}
        <li><Row icon="plus" title="Add account" onClick={() => setAdding(true)} /></li>
      </ul>
      {msg && <p class="secondary pad-x" role="status">{msg}</p>}
      {pick && (
        <Sheet title={label(pick)} meta={sub(pick)} onClose={() => setPick(null)} footer={
          <>
            {pick.id !== data.current && <Button kind="primary" block icon="user" onClick={() => act('account_switch', pick, `Switched to ${label(pick)}.`)}>Use this account</Button>}
            {pick.id !== data.current && <Button kind="danger" block icon="trash" onClick={() => act('account_remove', pick, `Removed ${label(pick)}.`)}>Remove from cc-gui</Button>}
          </>
        }>
          <p class="secondary">{pick.id === data.current
            ? 'Claude Code uses this account now. To use another one, pick it in the list.'
            : 'Switching waits if a turn is running. Claude Code in a Termux terminal picks up the change on its next start.'}</p>
        </Sheet>
      )}
      {adding && <AddAccount onClose={() => setAdding(false)} onDone={(d, text) => { setData(d); setMsg(text); setAdding(false) }} />}
    </section>
  )
}

function AddAccount ({ onClose, onDone }) {
  const [url, setUrl] = useState('')
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    call('account_login').then(r => setUrl(r.url), e => setErr(e.message))
  }, [])
  const close = () => { call('account_login_cancel').catch(() => {}); onClose() }
  const submit = async e => {
    e && e.preventDefault()
    setBusy(true)
    setErr('')
    try {
      const r = await call('account_login_code', { code })
      const a = r.accounts.find(x => x.id === r.added)
      const name = (a && (a.email || a.name)) || 'the new account'
      onDone(r, r.switched ? `Signed in and switched to ${name}.` : `Added ${name}. Switch to it after the running turn ends.`)
    } catch (e) {
      setErr(e.message)
      setBusy(false)
    }
  }
  return (
    <Sheet title="Add a Claude account" onClose={close} footer={
      <Button kind="primary" block icon="check" onClick={submit} disabled={!url || !code.trim() || busy}>{busy ? 'Signing in' : 'Sign in'}</Button>
    }>
      <p class="secondary">1. Open the sign-in page and sign in with the account to add.</p>
      {url
        ? <a class="btn btn-plain" href={url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={18} />Open sign-in page</a>
        : !err && <p class="meta">Starting the sign-in.</p>}
      <p class="secondary">2. Copy the code the page shows and paste it here.</p>
      <form onSubmit={submit}>
        <Field id="login-code" label="Code" value={code} onInput={e => setCode(e.currentTarget.value)} autocapitalize="off" autocomplete="off" spellcheck={false} />
      </form>
      {err && <p class="msg-error" role="alert">{err}</p>}
    </Sheet>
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
