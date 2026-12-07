// App state, the socket to the server, and the actions the screens call.
import { useEffect, useState } from 'preact/hooks'
import { DEFAULT_MODE, uid, toolLabel, costLine } from './util.js'

const TOKEN_KEY = 'cc-gui.token'
const CHAT_KEY = 'cc-gui.chat'
const PREFS_KEY = 'cc-gui.prefs'

function readJson (key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key))
    return v ?? fallback
  } catch {
    return fallback
  }
}

function emptyChat (cwd = '') {
  return { chatId: uid(), cwd, sessionId: null, items: [], runId: null, running: false, step: '', startedAt: 0, total: null, loading: false, gapNote: false }
}

const savedChat = readJson(CHAT_KEY, null)
const prefs = readJson(PREFS_KEY, {})

export let state = {
  conn: 'connecting', // connecting | open | offline | refused
  lastSeq: 0,
  fallback: false,
  screen: savedChat && savedChat.cwd ? 'chat' : 'projects',
  chat: savedChat && savedChat.cwd ? { ...emptyChat(savedChat.cwd), chatId: savedChat.chatId || uid(), sessionId: savedChat.sessionId || null } : emptyChat(),
  pending: [], // permission requests for the current chat
  mode: prefs.mode || DEFAULT_MODE,
  model: prefs.model || '',
  draft: '',
  toast: ''
}

const listeners = new Set()

export function set (patch) {
  const next = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...next }
  for (const fn of listeners) fn()
}

function setChat (patch) {
  set(s => ({ chat: { ...s.chat, ...(typeof patch === 'function' ? patch(s.chat) : patch) } }))
}

export function useStore () {
  const [, force] = useState(0)
  useEffect(() => {
    const fn = () => force(n => n + 1)
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, [])
  return state
}

function saveChatRef () {
  const c = state.chat
  localStorage.setItem(CHAT_KEY, JSON.stringify({ chatId: c.chatId, cwd: c.cwd, sessionId: c.sessionId }))
}

function savePrefs () {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ mode: state.mode, model: state.model }))
}

// ---- Token. It arrives once in the address bar as #t=..., then lives in localStorage.
export function takeTokenFromUrl () {
  const m = /[#&]t=([0-9a-f]{64})/.exec(location.hash)
  if (m) {
    localStorage.setItem(TOKEN_KEY, m[1])
    history.replaceState(null, '', location.pathname + location.search)
  }
}
const getToken = () => localStorage.getItem(TOKEN_KEY)

// ---- Socket
let ws = null
let retryTimer = null
let retryDelay = 1000
let opened = false
const calls = new Map()

export function connect () {
  clearTimeout(retryTimer)
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return
  const token = getToken()
  if (!token) {
    set({ conn: 'refused' })
    return
  }
  set({ conn: 'connecting' })
  opened = false
  const sock = new WebSocket(`ws://${location.host}/ws?t=${token}`)
  sock.binaryType = 'arraybuffer'
  ws = sock
  sock.onopen = () => {
    opened = true
    retryDelay = 1000
    set({ conn: 'open' })
    send({ type: 'hello', lastSeq: state.lastSeq, bootId })
  }
  sock.onmessage = e => {
    if (typeof e.data !== 'string') {
      onBinary(e.data)
      return
    }
    let msg
    try { msg = JSON.parse(e.data) } catch { return }
    onMessage(msg)
  }
  sock.onclose = () => {
    if (ws !== sock) return
    ws = null
    for (const [, c] of calls) c.reject(new Error("Can't reach the server."))
    calls.clear()
    if (!opened) {
      // The upgrade failed. If the server answers plain HTTP, it refused our token.
      fetch('/api/ping', { cache: 'no-store' })
        .then(r => {
          if (r.ok) set({ conn: 'refused' })
          else throw new Error()
        })
        .catch(() => { set({ conn: 'offline' }); scheduleRetry() })
      return
    }
    set({ conn: 'offline' })
    scheduleRetry()
  }
}

function scheduleRetry () {
  clearTimeout(retryTimer)
  if (document.visibilityState !== 'visible') return
  retryTimer = setTimeout(connect, retryDelay)
  retryDelay = Math.min(retryDelay * 2, 5000)
}

export function retry () {
  retryDelay = 1000
  connect()
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (!ws) retry()
  }
  for (const fn of visibilityHooks) fn(document.visibilityState === 'visible')
})
window.addEventListener('online', () => { if (!ws) retry() })
export const visibilityHooks = new Set()

export function send (obj) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(obj))
    return true
  }
  return false
}

export function call (method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = uid()
    if (!send({ type: 'rpc', id, method, params })) {
      reject(new Error("Can't reach the server. Run scripts/start.sh in Termux, then tap Retry."))
      return
    }
    const timer = setTimeout(() => {
      calls.delete(id)
      reject(new Error('The server did not answer in time. Check that scripts/start.sh is still running.'))
    }, 30000)
    calls.set(id, {
      resolve: v => { clearTimeout(timer); resolve(v) },
      reject: e => { clearTimeout(timer); reject(e) }
    })
  })
}

export const binaryHandlers = new Set()
function onBinary (data) {
  for (const fn of binaryHandlers) fn(data)
}

export const eventHooks = new Set()

function onMessage (msg) {
  if (msg.type === 'rpc_result') {
    const c = calls.get(msg.id)
    if (c) {
      calls.delete(msg.id)
      if (msg.error) c.reject(new Error(msg.error))
      else c.resolve(msg.result)
    }
    return
  }
  if (msg.type === 'welcome') {
    onWelcome(msg)
    return
  }
  if (msg.type === 'prompt_ack') {
    if (msg.error) {
      setChat(c => ({ items: [...c.items, { kind: 'error', text: msg.error }], running: false }))
    }
    return
  }
  if (typeof msg.seq === 'number') {
    if (msg.seq <= state.lastSeq && !replaying) return
    if (msg.seq > state.lastSeq) state.lastSeq = msg.seq
  }
  applyEvent(msg)
  for (const fn of eventHooks) fn(msg)
}

let replaying = false
let bootId = null

async function onWelcome (msg) {
  set({ fallback: !!msg.fallback })
  const chat = state.chat
  const fresh = state.lastSeq === 0 || msg.gap
  bootId = msg.bootId
  const active = msg.runs.find(r => r.chatId === chat.chatId)
  if (!active && chat.running) {
    // The server has no turn for this chat, for example because it restarted mid-turn.
    setChat(c => ({ running: false, runId: null, step: '', items: [...c.items, { kind: 'error', text: 'This turn stopped because the server restarted. Send the prompt again.' }] }))
  }
  if (fresh) {
    state.lastSeq = msg.seq
    if (chat.sessionId) await loadHistory(chat.sessionId, active ? active.text : null)
    if (active) {
      setChat({ runId: active.runId, running: true, startedAt: active.startedAt, step: active.step })
      replaying = true
      send({ type: 'replay', runId: active.runId })
      setTimeout(() => { replaying = false }, 1500)
    }
  }
  set({ pending: msg.pending.filter(p => p.chatId === state.chat.chatId) })
}

async function loadHistory (sessionId, cutAtPrompt) {
  setChat({ loading: true })
  try {
    const h = await call('session_history', { sessionId })
    let items = h.items
    if (cutAtPrompt) {
      // The running turn comes back through replay, so drop its part of the file.
      for (let i = items.length - 1; i >= 0; i--) {
        if (items[i].kind === 'user' && items[i].text.trim() === cutAtPrompt.trim()) {
          items = items.slice(0, i)
          break
        }
      }
    }
    if (h.truncated) items = [{ kind: 'note', text: 'Older messages are not shown.' }, ...items]
    setChat({ items, total: h.total, loading: false, cwd: state.chat.cwd || h.cwd })
  } catch (err) {
    setChat(c => ({ loading: false, items: [...c.items, { kind: 'error', text: err.message }] }))
  }
}

function closeOpenText (items) {
  const last = items[items.length - 1]
  if (last && last.kind === 'text' && last.open) items[items.length - 1] = { ...last, open: false }
}

function applyEvent (ev) {
  const chat = state.chat
  if (ev.chatId !== chat.chatId) return
  const items = chat.items.slice()
  switch (ev.type) {
    case 'turn_start': {
      const last = items[items.length - 1]
      if (!(last && last.kind === 'user' && last.text === ev.text)) items.push({ kind: 'user', text: ev.text })
      setChat({ items, runId: ev.runId, running: true, startedAt: ev.ts, step: 'Starting Claude Code' })
      return
    }
    case 'step':
      setChat({ step: ev.label })
      return
    case 'session':
      setChat({ sessionId: ev.sessionId })
      saveChatRef()
      return
    case 'text_delta': {
      const last = items[items.length - 1]
      if (last && last.kind === 'text' && last.open) items[items.length - 1] = { ...last, text: last.text + ev.text }
      else items.push({ kind: 'text', text: ev.text, open: true })
      setChat({ items })
      return
    }
    case 'tool_use':
      closeOpenText(items)
      if (!items.some(i => i.kind === 'tool' && i.id === ev.id)) {
        items.push({ kind: 'tool', id: ev.id, name: ev.name, input: ev.input, patch: ev.patch, status: 'running' })
      }
      setChat({ items })
      return
    case 'tool_result': {
      const idx = items.findIndex(i => i.kind === 'tool' && i.id === ev.id)
      if (idx >= 0) items[idx] = { ...items[idx], result: ev.content, isError: ev.isError, status: ev.isError ? 'failed' : 'done' }
      setChat({ items })
      return
    }
    case 'permission_request':
      if (!state.pending.some(p => p.requestId === ev.requestId)) set({ pending: [...state.pending, ev] })
      notifyIfHidden('Claude is waiting for your approval', approvalText(ev))
      return
    case 'permission_resolved':
      set({ pending: state.pending.filter(p => p.requestId !== ev.requestId) })
      return
    case 'result':
      closeOpenText(items)
      items.push({ kind: 'meta', text: costLine(ev), isError: ev.isError })
      setChat({ items, total: ev.total || chat.total, sessionId: ev.sessionId || chat.sessionId })
      saveChatRef()
      return
    case 'error':
      closeOpenText(items)
      items.push({ kind: 'error', text: ev.message })
      setChat({ items })
      return
    case 'turn_end': {
      closeOpenText(items)
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'tool' && items[i].status === 'running') items[i] = { ...items[i], status: 'stopped' }
      }
      setChat({ items, running: false, runId: null, step: '' })
      set({ pending: state.pending.filter(p => p.runId !== ev.runId) })
      notifyIfHidden('Claude finished', lastReply(items))
    }
  }
}

function approvalText (ev) {
  return toolLabel({ name: ev.tool, input: ev.input, status: 'running' }, state.chat.cwd)
}

function lastReply (items) {
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].kind === 'text') return items[i].text.slice(0, 140)
    if (items[i].kind === 'error') return items[i].text.slice(0, 140)
  }
  return 'The turn has ended.'
}

export const notifier = { show: null }
function notifyIfHidden (title, body) {
  if (document.visibilityState === 'visible' || replaying) return
  if (notifier.show) notifier.show(title, body)
}

// ---- Actions
export function go (screen) {
  set({ screen })
}

export function openProject (cwd) {
  set({ chat: emptyChat(cwd), pending: [], screen: 'chat' })
  saveChatRef()
}

export function newChat () {
  openProject(state.chat.cwd)
}

export function openSession (s) {
  set({ chat: { ...emptyChat(s.cwd), chatId: s.id, sessionId: s.id }, pending: [], screen: 'chat' })
  saveChatRef()
  loadHistory(s.id, null)
}

export function sendPrompt (text, attachments) {
  const c = state.chat
  text = text.trim()
  if (!text || c.running) return false
  const ok = send({
    type: 'prompt',
    chatId: c.chatId,
    text,
    cwd: c.cwd,
    sessionId: c.sessionId,
    attachments,
    mode: state.mode,
    model: state.model
  })
  if (!ok) {
    setChat({ items: [...c.items, { kind: 'error', text: "Can't reach the server. Run scripts/start.sh in Termux, then tap Retry." }] })
    return false
  }
  setChat({ items: [...c.items, { kind: 'user', text }], running: true, startedAt: Date.now(), step: 'Starting Claude Code' })
  return true
}

export function interrupt () {
  if (state.chat.runId) send({ type: 'interrupt', runId: state.chat.runId })
}

export function answerPermission (requestId, decision, note) {
  send({ type: 'permission', requestId, decision, note })
  set({ pending: state.pending.filter(p => p.requestId !== requestId) })
}

export function setMode (mode) {
  set({ mode })
  savePrefs()
  if (state.chat.runId) send({ type: 'set_mode', runId: state.chat.runId, mode })
}

export function setModel (model) {
  set({ model })
  savePrefs()
}

export function setDraft (draft) {
  state.draft = draft
}
