import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { useStore, go, newChat, sendPrompt, interrupt, answerPermission, setMode, setModel, setDraft, state, attachImage, removeAttachment, setScreen, insertIntoDraft, imageUrl, toolImageUrl, sendNextQueued, sendQueuedNow, removeQueued, editQueued } from '../store.js'
import { Limits } from '../components/Limits.jsx'
import { ScreenView } from '../components/ScreenView.jsx'
import { Header } from '../components/Header.jsx'
import { Button } from '../components/Button.jsx'
import { Sheet } from '../components/Sheet.jsx'
import { Row } from '../components/Row.jsx'
import { Field } from '../components/Field.jsx'
import { CodeBlock, copyText } from '../components/CodeBlock.jsx'
import { Toast, toast } from '../components/Toast.jsx'
import { Markdown } from '../components/Markdown.jsx'
import { Diff } from '../components/Diff.jsx'
import { Icon } from '../components/Icon.jsx'
import { ConnBanner } from '../components/Banner.jsx'
import { MODES, MODELS, modeLabel, toolLabel, statusWord, baseName, homeShort, clock, money, tokens, relPath, middle, localResetTimes } from '../util.js'
import { langFromPath } from '../syntax.js'

const SHOWN = 120

export function Chat () {
  const s = useStore()
  const c = s.chat
  const [openTool, setOpenTool] = useState(null)
  const [sheet, setSheet] = useState(null) // 'mode' | 'menu'
  const scroller = useRef(null)
  const stick = useRef(true)
  // Long chats draw only their recent part. Every item drawn costs memory in Chrome.
  const [shown, setShown] = useState(SHOWN)
  useEffect(() => setShown(SHOWN), [c.chatId])
  const from = Math.max(0, c.items.length - shown)
  const keep = useRef(0)
  const showEarlier = () => {
    const el = scroller.current
    keep.current = el ? el.scrollHeight - el.scrollTop : 0
    setShown(n => n + SHOWN)
  }
  // Earlier messages go above, so keep the view where it was.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && keep.current) { el.scrollTop = el.scrollHeight - keep.current; keep.current = 0 }
  }, [shown])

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
        <Button kind="quiet" icon="phone" iconOnly onClick={() => setScreen({ open: !s.phone.open })} aria-pressed={s.phone.open} aria-label="Phone screen" />
        <Button kind="quiet" icon="menu" iconOnly onClick={() => setSheet('menu')}>Menu</Button>
      </Header>
      <ConnBanner />
      {s.phone.open && <ScreenView />}
      <main class="scroll" ref={scroller} onScroll={onScroll}>
        <div class="chat">
          {c.loading && <p class="secondary">Loading the session.</p>}
          {!c.loading && c.items.length === 0 && (
            <p class="empty">Send a prompt to start. Claude works in {homeShort(c.cwd)}.</p>
          )}
          {from > 0 && <Button kind="plain" icon="up" onClick={showEarlier}>Show earlier messages</Button>}
          {c.items.slice(from).map((item, j) => { const i = from + j; return <Item key={i} item={item} cwd={c.cwd} sessionId={c.sessionId} reply={item.kind === 'meta' ? turnText(c.items, i) : ''} plain={item.kind === 'text' && afterCommand(c.items, i)} onOpen={() => setOpenTool(item)} /> })}
        </div>
        <p class="sr-only" role="status">{!c.running && c.items.length > 0 && c.items[c.items.length - 1].kind === 'meta' ? 'Claude finished.' : ''}</p>
      </main>
      <Toast />
      <Composer chat={c} mode={s.mode} model={s.model} onMode={() => setSheet('mode')} attachments={s.attachments} snippets={s.snippets} draftVersion={s.draftVersion} />
      {openTool && <ToolSheet item={c.items.find(x => x.kind === 'tool' && x.id === openTool.id) || openTool} cwd={c.cwd} onClose={() => setOpenTool(null)} />}
      {sheet === 'mode' && <ModeSheet mode={s.mode} model={s.model} onClose={() => setSheet(null)} />}
      {sheet === 'menu' && <MenuSheet onClose={() => setSheet(null)} />}
      {s.pending.length > 0 && <PermissionSheet req={s.pending[0]} count={s.pending.length} cwd={c.cwd} />}
    </div>
  )
}

// The text Claude wrote in the turn that ends at index end, for the Copy button on its meta line.
function turnText (items, end) {
  const parts = []
  for (let i = end - 1; i >= 0 && items[i].kind !== 'user'; i--) if (items[i].kind === 'text') parts.unshift(items[i].text)
  return parts.join('\n\n')
}

// True when the text item at i answers a prompt that was a slash command.
function afterCommand (items, i) {
  for (let j = i - 1; j >= 0; j--) {
    if (items[j].kind === 'user') return /^\/[\w:-]+(\s|$)/.test(items[j].text || '')
  }
  return false
}

async function copyReply (text) {
  if (await copyText(text)) toast('Copied')
  else toast('Copy failed', 'failed')
}

function Item ({ item, cwd, sessionId, reply, plain, onOpen }) {
  switch (item.kind) {
    case 'user':
      return (
        <div class="msg-user">
          <div class="who meta">You</div>
          {item.images && item.images.length > 0 && <ImageStrip cwd={cwd} paths={item.images} />}
          {item.text && <div class="text">{item.text}</div>}
        </div>
      )
    case 'text':
      return <Reply text={item.text} plain={plain} />
    case 'tool': {
      const word = statusWord(item)
      const row = (
        <button type="button" class="tool-row" onClick={onOpen} aria-label={`${toolLabel(item, cwd)}, ${word}. Show details`}>
          <span class="tool-label">{toolLabel(item, cwd)}</span>
          <span key={word} class={'tool-status st-' + word}>{word}</span>
        </button>
      )
      // An image Claude looked at, such as a screenshot it read, shows under the row.
      if (item.image && item.status !== 'failed') {
        return (
          <div class="tool-edit">
            {row}
            <ToolImage sessionId={sessionId} id={item.id} name={toolLabel(item, cwd)} />
          </div>
        )
      }
      // File edits show their diff right in the chat. A long one shows its start and opens in full.
      // A failed edit changed nothing, but a failed command may still have changed files.
      if (!item.patch || (item.status === 'failed' && item.name !== 'Bash')) return row
      return (
        <div class="tool-edit">
          {row}
          <Diff patch={item.patch} max={14} onMore={onOpen} label={relPath(item.input && item.input.file_path, cwd)} />
        </div>
      )
    }
    case 'meta':
      return (
        <div class={'turn-meta' + (item.isError ? ' st-failed' : '')}>
          <span>{item.isError ? 'Turn failed · ' : ''}{item.text}</span>
          {reply && <button type="button" class="copy-turn" onClick={() => copyReply(reply)} aria-label="Copy Claude's reply"><Icon name="copy" size={16} />Copy</button>}
        </div>
      )
    case 'note':
      return <div class="turn-meta">{item.text}</div>
    case 'error':
      return <div class="msg-error" role="alert">{localResetTimes(item.text)}</div>
  }
  return null
}

// Images sent with a prompt, in a row that scrolls sideways. Tap one to see it full size.
function ImageStrip ({ cwd, paths, onRemove }) {
  const [big, setBig] = useState(null)
  return (
    <>
      <ul class="img-strip" aria-label="Attached images">
        {paths.map(p => (
          <li key={p}>
            <button type="button" class="img-thumb" onClick={() => setBig(p)} aria-label={`Show ${p.split('/').pop()}`}>
              <Img cwd={cwd} path={p} />
            </button>
            {onRemove && <button type="button" class="img-remove" onClick={() => onRemove(p)} aria-label={`Remove ${p.split('/').pop()}`}><Icon name="x" size={14} /></button>}
          </li>
        ))}
      </ul>
      {big && (
        <button type="button" class="img-full" onClick={() => setBig(null)} aria-label="Close image">
          <Img cwd={cwd} path={big} />
        </button>
      )}
    </>
  )
}

// The image a tool gave Claude. Tap it to see it full size.
function ToolImage ({ sessionId, id, name }) {
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)
  const [big, setBig] = useState(false)
  useEffect(() => {
    let live = true
    toolImageUrl(sessionId, id).then(u => { if (live) setSrc(u) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [sessionId, id])
  if (failed) return null
  return (
    <>
      <button type="button" class="tool-image" onClick={() => setBig(true)} aria-label={`Show the image from ${name} full size`}>
        {src ? <img src={src} alt="" /> : <span class="img-missing" />}
      </button>
      {big && (
        <button type="button" class="img-full" onClick={() => setBig(false)} aria-label="Close image">
          <img src={src} alt="" />
        </button>
      )}
    </>
  )
}

function Img ({ cwd, path }) {
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let live = true
    imageUrl(cwd, path).then(u => { if (live) setSrc(u) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [cwd, path])
  if (failed) return <span class="img-missing meta">{path.split('/').pop()}</span>
  return src ? <img src={src} alt="" /> : <span class="img-missing" />
}

// A reply from Claude. The Copy button on the turn's last line copies it, and text can be
// selected as usual.
// Output of a slash command such as /usage is laid out with line breaks and spaces, so it shows
// as typed instead of as Markdown.
function Reply ({ text, plain }) {
  if (plain) return <div class="msg-reply"><pre class="cmd-output">{localResetTimes(text)}</pre></div>
  return (
    <div class="msg-reply">
      <Markdown text={localResetTimes(text)} />
    </div>
  )
}

const Speech = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)

function Composer ({ chat, mode, onMode, attachments, snippets, draftVersion }) {
  const [text, setText] = useState(state.draft || '')
  const [now, setNow] = useState(Date.now())
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [listening, setListening] = useState(false)
  const ta = useRef(null)
  const fileInput = useRef(null)
  const rec = useRef(null)

  // Another screen changed the draft, for example a long press in Files or a share.
  useEffect(() => { setText(state.draft || '') }, [draftVersion])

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
  const canSend = !!text.trim() || attachments.length > 0

  const onFiles = async e => {
    const files = [...e.currentTarget.files]
    e.currentTarget.value = ''
    setError('')
    for (const f of files) {
      setBusy(`Uploading ${f.name}`)
      try { await attachImage(f) } catch (err) { setError(err.message) }
    }
    setBusy('')
  }

  const dictate = () => {
    if (listening && rec.current) { rec.current.stop(); return }
    const r = new Speech()
    r.lang = navigator.language || 'en-US'
    r.interimResults = false
    r.continuous = false
    r.onresult = ev => {
      const said = [...ev.results].map(x => x[0].transcript).join(' ').trim()
      if (said) {
        const cur = state.draft || ''
        update(cur && !/\s$/.test(cur) ? cur + ' ' + said : cur + said)
      }
    }
    r.onerror = ev => { if (ev.error !== 'no-speech' && ev.error !== 'aborted') setError(`Dictation stopped (${ev.error}). Check that Chrome may use the microphone.`) }
    r.onend = () => setListening(false)
    rec.current = r
    setError('')
    setListening(true)
    r.start()
  }

  const useSnippet = sn => {
    const cur = state.draft || ''
    update(cur && !/\s$/.test(cur) ? cur + ' ' + sn.text : cur + sn.text)
    if (ta.current) ta.current.focus()
  }

  return (
    <div class="composer">
      <Limits />
      {chat.running && (
        <div class="status-line" role="status">
          <span key={chat.step} class={'step' + (waiting ? ' st-waiting' : '')}>{chat.step || 'Working'}</span><span aria-hidden="true"> · {clock(now - chat.startedAt)}</span>
        </div>
      )}
      {snippets.length > 0 && (
        <div class="chips" role="list" aria-label="Snippets">
          {snippets.map((sn, i) => <button key={i} type="button" role="listitem" class="chip" onClick={() => useSnippet(sn)}><Icon name="snippet" size={16} />{sn.name}</button>)}
        </div>
      )}
      {(chat.queue || []).length > 0 && <Queue chat={chat} />}
      {attachments.length > 0 && <ImageStrip cwd={chat.cwd} paths={attachments} onRemove={removeAttachment} />}
      {busy && <p class="meta" role="status">{busy}</p>}
      {error && <p class="msg-error" role="alert">{error}</p>}
      <div class="dock">
        <label for="prompt" class="sr-only">Prompt</label>
        <textarea
          id="prompt"
          ref={ta}
          class="dock-input"
          rows={1}
          placeholder={listening ? 'Listening' : 'Ask Claude to build, fix or ship'}
          value={text}
          onInput={e => update(e.currentTarget.value)}
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() } }}
        />
        <div class="dock-bar">
          <Button kind="quiet" small icon="image" iconOnly onClick={() => fileInput.current.click()} aria-label="Attach image" />
          {Speech && <Button kind="quiet" small icon={listening ? 'stop' : 'mic'} iconOnly onClick={dictate} aria-pressed={listening} aria-label={listening ? 'Stop dictating' : 'Dictate'} />}
          {listening ? <Wave /> : <span class="spacer" />}
          <button type="button" class="mode-label" onClick={onMode} aria-label={`Mode is ${modeLabel(mode)}. Change mode or model`}>
            <strong>{modeLabel(mode)}</strong>
          </button>
          {chat.running && <Button kind={canSend ? 'quiet' : 'primary'} small icon="stop" onClick={interrupt} disabled={chat.stopping}>{chat.stopping ? 'Stopping' : 'Stop'}</Button>}
          {(!chat.running || canSend) && (
            <Button kind="primary" small icon={!chat.running && (chat.queue || []).length ? 'queue' : 'send'} onClick={submit} disabled={!canSend}>{!chat.running && (chat.queue || []).length ? 'Queue' : 'Send'}</Button>
          )}
        </div>
        <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={onFiles} />
      </div>
    </div>
  )
}

// Prompts waiting for the running turn to end. Edit puts one back in the prompt box.
function Queue ({ chat }) {
  const paused = !chat.running && chat.queuePaused
  return (
    <section class="queue" aria-label="Queued prompts">
      <div class="queue-head">
        <span class="meta">{paused ? 'Queue paused after the last turn stopped or failed' : `Queued · sends when Claude finishes`}</span>
        {paused && <Button kind="primary" small icon="play" onClick={sendNextQueued}>Send next</Button>}
      </div>
      <ol class="queue-list">
        {chat.queue.map((q, i) => (
          <li key={q.id} class="queue-item">
            <span class="queue-n meta" aria-hidden="true">{i + 1}</span>
            <span class="queue-text">{q.text}{q.attachments.length ? <span class="meta"> · {q.attachments.length} image{q.attachments.length > 1 ? 's' : ''}</span> : null}</span>
            <Button kind="quiet" icon="send" iconOnly class="icon-btn" onClick={() => sendQueuedNow(q.id)} aria-label={`Send queued prompt ${i + 1} now`} tip={chat.running ? 'Send into this turn' : 'Send now'} />
            <Button kind="quiet" icon="pencil" iconOnly class="icon-btn" onClick={() => editQueued(q.id)} aria-label={`Edit queued prompt ${i + 1}`} tip="Edit" />
            <Button kind="quiet" icon="trash" iconOnly class="icon-btn" onClick={() => removeQueued(q.id)} aria-label={`Remove queued prompt ${i + 1}`} tip="Remove" />
          </li>
        ))}
      </ol>
    </section>
  )
}

// Bars that move while dictation listens. They show that the microphone is on, not the sound level.
function Wave () {
  return (
    <span class="wave" aria-hidden="true">
      {Array.from({ length: 14 }, (_, i) => <i key={i} style={{ animationDelay: `${-((i * 137) % 900)}ms` }} />)}
    </span>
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
          <Button kind="primary" block icon="check" onClick={() => answerPermission(req.requestId, 'once')}>{isPlan ? 'Approve plan' : 'Allow once'}</Button>
          {!isPlan && <Button kind="plain" block icon="shield" onClick={() => answerPermission(req.requestId, 'session')}>{req.kind === 'command' ? 'Allow this exact command for this session' : req.kind === 'edit' ? 'Allow all edits for this session' : 'Allow this tool for this session'}</Button>}
          <Button kind="danger" block icon={isPlan ? 'pencil' : 'x'} onClick={() => answerPermission(req.requestId, 'deny', note)}>{isPlan ? 'Keep planning' : 'Deny'}</Button>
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
              title={<span class="choice"><span class="check">{mode === m.id && <Icon name="check" size={18} />}</span><span>{m.label}</span></span>}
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
              title={<span class="choice"><span class="check">{model === m.id && <Icon name="check" size={18} />}</span><span>{m.label}</span></span>}
              label={`${m.label}${model === m.id ? ', selected' : ''}`}
              onClick={() => { setModel(m.id); setCustom('') }}
            />
          </li>
        ))}
      </ul>
      <div class="field-row">
        <Field id="model-id" label="Other model id" value={custom} onInput={e => setCustom(e.currentTarget.value)} autocapitalize="off" spellcheck={false} />
        <Button kind="plain" icon="chip" disabled={!custom.trim()} onClick={() => setModel(custom.trim())}>Use model</Button>
      </div>
    </Sheet>
  )
}

function MenuSheet ({ onClose }) {
  const pick = fn => () => { onClose(); fn() }
  return (
    <Sheet title="Menu" onClose={onClose}>
      <ul class="list">
        <li><Row icon="plus" title="New chat in this folder" onClick={pick(newChat)} /></li>
        <li><Row icon="file" title="Files in this project" onClick={pick(() => go('files'))} /></li>
        <li><Row icon="list" title="Sessions" onClick={pick(() => go('sessions'))} /></li>
        <li><Row icon="folder" title="Projects" onClick={pick(() => go('projects'))} /></li>
        <li><Row icon="gear" title="Settings" onClick={pick(() => go('settings'))} /></li>
      </ul>
    </Sheet>
  )
}
