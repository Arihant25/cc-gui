import { useEffect, useState } from 'preact/hooks'
import { call, go, useStore } from '../store.js'
import { Header } from '../components/Header.jsx'
import { Field } from '../components/Field.jsx'
import { Button } from '../components/Button.jsx'
import { ConnBanner } from '../components/Banner.jsx'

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
        {cfg && (
          <form class="pad stack" onSubmit={save}>
            <Field id="roots" label="Project folders, one per line" multiline rows={3} value={roots} onInput={e => setRoots(e.currentTarget.value)} autocapitalize="off" spellcheck={false} />
            <Field id="model" label="Default model (empty uses Claude Code's default)" value={model} onInput={e => setModel(e.currentTarget.value)} autocapitalize="off" spellcheck={false} />
            <Button kind="primary" type="submit">Save settings</Button>
            {msg && <p class="secondary" role="status">{msg}</p>}
            <p class="meta">
              Server port {cfg.port}. {cfg.fallback ? 'Turns run through claude -p because the Agent SDK did not load, so approvals in the app are off.' : 'Turns run through the Agent SDK.'}
            </p>
          </form>
        )}
      </div>
    </div>
  )
}
