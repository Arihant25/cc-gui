import { useEffect, useState } from 'preact/hooks'
import { call, go, openSession, useStore } from '../store.js'
import { Header } from '../components/Header.jsx'
import { Field } from '../components/Field.jsx'
import { Row } from '../components/Row.jsx'
import { ConnBanner } from '../components/Banner.jsx'
import { MiddleText } from '../components/MiddleText.jsx'
import { homeShort, shortDate, money } from '../util.js'

export function Sessions () {
  const s = useStore()
  const [query, setQuery] = useState('')
  const [list, setList] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (s.conn !== 'open') return
    const t = setTimeout(() => {
      call('sessions', { query }).then(l => { setList(l); setError('') }, e => setError(e.message))
    }, query ? 250 : 0)
    return () => clearTimeout(t)
  }, [query, s.conn])

  return (
    <div class="screen">
      <Header title="Sessions" onBack={() => go(s.chat.cwd ? 'chat' : 'projects')} backLabel="Back" />
      <ConnBanner />
      <div class="pad">
        <Field id="search" label="Search prompts" type="search" value={query} onInput={e => setQuery(e.currentTarget.value)} autocomplete="off" />
      </div>
      <div class="scroll">
        {error && <p class="pad msg-error">{error}</p>}
        {list && list.length === 0 && (
          <p class="empty">{query ? 'No session has a prompt with that text. Try fewer words.' : 'No sessions yet. Pick a project and send a prompt.'}</p>
        )}
        <ul class="list">
          {list && list.map(x => (
            <li key={x.id}>
              <Row
                clamp
                title={x.title}
                sub={<MiddleText text={`${homeShort(x.cwd)} · ${shortDate(x.mtime)}${x.total ? ' · ' + money(x.total.cost) : ''}`} />}
                onClick={() => openSession(x)}
                label={`Resume session: ${x.title.slice(0, 80)}`}
              />
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
