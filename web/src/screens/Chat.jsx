import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useStore, go, newChat, sendPrompt, interrupt, answerPermission, setMode, setModel, setDraft, state } from '../store.js'
import { Header } from '../components/Header.jsx'
import { Button } from '../components/Button.jsx'
import { Sheet } from '../components/Sheet.jsx'
import { Row } from '../components/Row.jsx'
import { Field } from '../components/Field.jsx'
import { CodeBlock } from '../components/CodeBlock.jsx'
import { Markdown } from '../components/Markdown.jsx'
import { Diff } from '../components/Diff.jsx'
import { ConnBanner } from '../components/Banner.jsx'
import { MODES, MODELS, modeLabel, toolLabel, statusWord, baseName, homeShort, clock, money, tokens, relPath, middle } from '../util.js'
import { langFromPath } from '../syntax.js'

export function Chat () {
  const s = useStore()
  const c = s.chat
  const [openTool, setOpenTool] = useState(null)
  const [sheet, setSheet] = useState(null) // 'mode' | 'menu'
  const scroller = useRef(null)
  const stick = useRef(true)

  const onScroll = () => {
    const el = scroller.current
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
  }
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [c.items, c.running])

  const total = c.total
  const sub = [homeShort(c.cwd), total ? `${money(total.cost)} total · ${tokens(total.tokensIn)} in · ${tokens(total.tokensOut)} out` : ''].filter(Boolean).join(' · ')

  return (
    <div class="screen">
      <Header title={middle(baseName(c.cwd), 40)} sub={sub} onBack={() => go('projects')} backLabel="Projects">
        <Button kind="quiet" onClick={() => setSheet('menu')}>Menu</Button>
      </Header>
      <ConnBanner />
      <main class="scroll" ref={scroller} onScroll={onScroll}>
        <div class="chat" aria-live="polite">
          {c.loading && <p class="secondary">Loading the session.</p>}
          {!c.loading && c.items.length === 0 && (
            <p class="empty">Send a prompt to start. Claude works in {homeShort(c.cwd)}.</p>
          )}
          {c.items.map((item, i) => <Item key={i} item={item} cwd={c.cwd} onOpen={() => setOpenTool(item)} />)}
        </div>
      </main>
      <Composer chat={c} mode={s.mode} model={s.model} onMode={() => setSheet('mode')} />
      {openTool && <ToolSheet item={c.items.find(x => x.kind === 'tool' && x.id === openTool.id) || openTool} cwd={c.cwd} onClose={() => setOpenTool(null)} />}
      {sheet === 'mode' && <ModeSheet mode={s.mode} model={s.model} onClose={() => setSheet(null)} />}
      {sheet === 'menu' && <MenuSheet onClose={() => setSheet(null)} />}
      {s.pending.length > 0 && <PermissionSheet req={s.pending[0]} count={s.pending.length} cwd={c.cwd} />}
    </div>
  )
}

function Item ({ item, cwd, onOpen }) {
  switch (item.kind) {
    case 'user':
      return (
        <div class="msg-user">
          <div class="who meta">You</div>
          <div class="text">{item.text}</div>
        </div>
      )
    case 'text':
      return <div class="msg-reply"><Markdown text={item.text} /></div>
    case 'tool': {
      const word = statusWord(item)
      return (
        <button type="button" class="tool-row" onClick={onOpen} aria-label={`${toolLabel(item, cwd)}, ${word}. Show details`}>
          <span class="tool-label">{toolLabel(item, cwd)}</span>
          <span class={'tool-status st-' + word}>{word}</span>
        </button>
      )
    }
    case 'meta':
      return <div class={'turn-meta' + (item.isError ? ' st-failed' : '')}>{item.isError ? 'Turn failed · ' : ''}{item.text}</div>
    case 'note':
      return <div class="turn-meta">{item.text}</div>
    case 'error':
      return <div class="msg-error" role="alert">{item.text}</div>
  }
  return null
}

function Composer ({ chat, mode, onMode }) {
  const [text, setText] = useState(state.draft || '')
  const [now, setNow] = useState(Date.now())
  const ta = useRef(null)

  useEffect(() => {
    if (!chat.running) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [chat.running])

  useLayoutEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight + 2, window.innerHeight * 0.4) + 'px'
  }, [text])

  const update = v => { setText(v); setDraft(v) }
  const submit = () => {
    if (sendPrompt(text)) update('')
  }
  const waiting = /approval/i.test(chat.step)

  return (
    <div class="composer">
      {chat.running && (
        <div class="status-line" role="status">
          <span class={waiting ? 'st-waiting' : ''}>{chat.step || 'Working'}</span> · {clock(now - chat.startedAt)}
        </div>
      )}
      <div class="composer-top">
        <label for="prompt">Prompt</label>
        <button type="button" class="mode-label" onClick={onMode} aria-label={`Mode is ${modeLabel(mode)}. Change mode or model`}>
          Mode: <strong>{modeLabel(mode)}</strong>
        </button>
      </div>
      <div class="composer-row">
        <textarea
          id="prompt"
          ref={ta}
          class="input"
          rows={1}
          value={text}
          onInput={e => update(e.currentTarget.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } }}
        />
        {chat.running
          ? <Button kind="primary" onClick={interrupt}>Stop</Button>
          : <Button kind="primary" onClick={submit} disabled={!text.trim()}>Send</Button>}
      </div>
    </div>
  )
}

function ToolSheet ({ item, cwd, onClose }) {
  const i = item.input || {}
  let inputView
  if (item.patch) inputView = <Diff patch={item.patch} />
  else if (item.name === 'Bash') inputView = <CodeBlock code={i.command} lang="bash" label="command" />
  else if (item.name === 'Write') inputView = <CodeBlock code={i.content} lang={langFromPath(i.file_path)} label={relPath(i.file_path, cwd)} />
  else inputView = <CodeBlock code={JSON.stringify(i, null, 2)} lang="json" label="input" />
  const word = statusWord(item)
  return (
    <Sheet title={toolLabel(item, cwd)} meta={<span class={'st-' + word}>{word}</span>} onClose={onClose}>
      <h3>Input</h3>
      {inputView}
      <h3>Output</h3>
      {item.result != null
        ? <CodeBlock code={item.result} label={item.isError ? 'error' : 'output'} />
        : <p class="secondary">{item.status === 'running' ? 'The tool is still running.' : 'No output was recorded.'}</p>}
    </Sheet>
  )
}

function PermissionSheet ({ req, count, cwd }) {
  const [note, setNote] = useState('')
  useEffect(() => setNote(''), [req.requestId])
  const i = req.input || {}
  let title
  let body
  if (req.kind === 'edit') {
    title = `Allow edit to ${relPath(i.file_path || i.notebook_path, cwd)}?`
    body = req.patch ? <Diff patch={req.patch} /> : <CodeBlock code={JSON.stringify(i, null, 2)} lang="json" label="input" />
  } else if (req.kind === 'command') {
    title = 'Allow command?'
    body = (
      <>
        {i.description && <p class="secondary">{i.description}</p>}
        <CodeBlock code={i.command} lang="bash" label="command" />
      </>
    )
  } else if (req.kind === 'plan') {
    title = 'Approve plan?'
    body = <Markdown text={i.plan || ''} />
  } else {
    title = `Allow ${toolLabel({ name: req.tool, input: i, status: 'running' }, cwd)}?`
    body = <CodeBlock code={JSON.stringify(i, null, 2)} lang="json" label="input" />
  }
  const isPlan = req.kind === 'plan'
  return (
    <Sheet
      title={title}
      meta={count > 1 ? `1 of ${count} waiting` : 'Claude is waiting for your answer'}
      footer={
        <>
          <Button kind="primary" block onClick={() => answerPermission(req.requestId, 'once')}>{isPlan ? 'Approve plan' : 'Allow once'}</Button>
          {!isPlan && <Button kind="plain" block onClick={() => answerPermission(req.requestId, 'session')}>Allow for this session</Button>}
          <Button kind="danger" block onClick={() => answerPermission(req.requestId, 'deny', note)}>{isPlan ? 'Keep planning' : 'Deny'}</Button>
        </>
      }
    >
      {body}
      <Field id="deny-note" label={isPlan ? 'Note for Claude about the plan (optional, sent with Keep planning)' : 'Note for Claude (optional, sent with Deny)'} multiline rows={2} value={note} onInput={e => setNote(e.currentTarget.value)} />
    </Sheet>
  )
}

function ModeSheet ({ mode, model, onClose }) {
  const [custom, setCustom] = useState(MODELS.some(m => m.id === model) ? '' : model)
  return (
    <Sheet title="Mode and model" onClose={onClose}>
      <h3>Permission mode</h3>
      <ul class="list" role="radiogroup" aria-label="Permission mode">
        {MODES.map(m => (
          <li key={m.id}>
            <Row
              title={<span class="choice"><span class="mark" aria-hidden="true">{mode === m.id ? '✓' : ''}</span><span>{m.label}</span></span>}
              sub={m.help}
              label={`${m.label}${mode === m.id ? ', selected' : ''}`}
              onClick={() => setMode(m.id)}
            />
          </li>
        ))}
      </ul>
      <h3>Model for the next prompt</h3>
      <ul class="list" aria-label="Model">
        {MODELS.map(m => (
          <li key={m.id}>
            <Row
              title={<span class="choice"><span class="mark" aria-hidden="true">{model === m.id ? '✓' : ''}</span><span>{m.label}</span></span>}
              label={`${m.label}${model === m.id ? ', selected' : ''}`}
              onClick={() => { setModel(m.id); setCustom('') }}
            />
          </li>
        ))}
      </ul>
      <div class="field-row">
        <Field id="model-id" label="Other model id" value={custom} onInput={e => setCustom(e.currentTarget.value)} autocapitalize="off" spellcheck={false} />
        <Button kind="plain" disabled={!custom.trim()} onClick={() => setModel(custom.trim())}>Use model</Button>
      </div>
    </Sheet>
  )
}

function MenuSheet ({ onClose }) {
  const pick = fn => () => { onClose(); fn() }
  return (
    <Sheet title="Menu" onClose={onClose}>
      <ul class="list">
        <li><Row title="New chat in this folder" onClick={pick(newChat)} /></li>
        <li><Row title="Sessions" onClick={pick(() => go('sessions'))} /></li>
        <li><Row title="Projects" onClick={pick(() => go('projects'))} /></li>
        <li><Row title="Settings" onClick={pick(() => go('settings'))} /></li>
      </ul>
    </Sheet>
  )
}
