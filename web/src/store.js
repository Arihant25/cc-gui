// App state, the socket to the server, and the actions the screens call.
import { useEffect, useState } from 'preact/hooks'
import { DEFAULT_MODE, uid, toolLabel, costLine, splitAttached } from './util.js'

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
  // queue holds prompts sent while a turn runs. queuePaused stops it after Stop or a failed turn.
  return { chatId: uid(), cwd, sessionId: null, items: [], runId: null, running: false, step: '', startedAt: 0, total: null, loading: false, gapNote: false, queue: [], queuePaused: false, stopping: false, sendAfterStop: false, failed: false }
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
  attachments: [], // paths relative to the project, waiting to go with the next prompt
  limits: null,
  active: [], // turns running now, in any chat: { runId, chatId, cwd, sessionId, text, startedAt, step }
  system: null,
  adb: null,
  phone: { open: sessionStorage.getItem('cc-gui-screen') === '1', full: false, url: '', fps: 0, slow: 0, lastFrameAt: 0 },
  screenActions: [], // newest first, at most 10
  snippets: [],
  share: null, // text shared from another app, waiting for a project
  toast: null // { text, tone, id } shown briefly above the prompt dock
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
  const visible = document.visibilityState === 'visible'
  send({ type: 'visibility', visible })
  if (visible) {
    if (!ws) retry()
    if (state.phone.open) send({ type: 'screen', on: true })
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
const frameTimes = []
function onBinary (data) {
  const now = Date.now()
  frameTimes.push(now)
  while (frameTimes.length && now - frameTimes[0] > 5000) frameTimes.shift()
  const fps = frameTimes.length > 1 ? (frameTimes.length - 1) / ((now - frameTimes[0]) / 1000) : 0
  const old = state.phone.url
  const url = URL.createObjectURL(new Blob([data], { type: 'image/png' }))
  set(s => ({ phone: { ...s.phone, url, fps, slow: 0, lastFrameAt: now } }))
  if (old) setTimeout(() => URL.revokeObjectURL(old), 1000)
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
  if (msg.type === 'system') {
    set({ system: msg.system })
    return
  }
  if (msg.type === 'limits') {
    set({ limits: msg.limits })
    return
  }
  if (msg.type === 'adb_status') {
    set({ adb: msg.status })
    return
  }
  if (msg.type === 'screen_slow') {
    set(s => ({ phone: { ...s.phone, slow: msg.ms } }))
    return
  }
  if (msg.type === 'frame_meta') return
  if (msg.type === 'inject_ack') {
    if (msg.error) setChat(c => ({ queue: (c.queue || []).map(q => (q.id === msg.clientId ? { ...q, injectFailed: true } : q)) }))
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
  if (msg.type === 'screen_action') {
    if (!state.screenActions.some(a => a.seq === msg.seq)) set({ screenActions: [msg, ...state.screenActions].slice(0, 10) })
    return
  }
  trackActive(msg)
  applyEvent(msg)
  if (msg.note) notifyFor(msg)
  for (const fn of eventHooks) fn(msg)
}

// Keeps state.active, the turns running in any chat, for the main page.
function trackActive (ev) {
  const list = state.active
  const i = list.findIndex(r => r.runId === ev.runId)
  if (ev.type === 'turn_start') {
    if (i < 0) set({ active: [...list, { runId: ev.runId, chatId: ev.chatId, cwd: ev.cwd, sessionId: null, text: ev.text, startedAt: ev.ts, step: 'Starting Claude Code' }] })
  } else if (ev.type === 'turn_end') {
    if (i >= 0) set({ active: list.filter(r => r.runId !== ev.runId) })
  } else if (i >= 0 && (ev.type === 'step' || ev.type === 'session' || ev.type === 'permission_request')) {
    const r = { ...list[i] }
    if (ev.type === 'step') r.step = ev.label
    if (ev.type === 'session' && ev.sessionId) r.sessionId = ev.sessionId
    if (ev.type === 'permission_request') r.step = 'Waiting for your approval'
    set({ active: list.map((x, j) => (j === i ? r : x)) })
  }
}

// Opens the chat of a running turn from the main page.
export function openRun (run) {
  if (state.chat.chatId === run.chatId) { go('chat'); return }
  if (run.sessionId) { openSession({ id: run.sessionId, cwd: run.cwd }); return }
  // A new chat that has no session id yet: follow the turn from its start.
  set({ chat: { ...emptyChat(run.cwd), chatId: run.chatId, runId: run.runId, running: true, startedAt: run.startedAt, step: run.step }, pending: [], screen: 'chat', attachments: [] })
  saveChatRef()
  call('runs').then(r => set({ pending: r.pending.filter(p => p.chatId === run.chatId) }), () => {})
  replaying = true
  send({ type: 'replay', runId: run.runId })
  setTimeout(() => { replaying = false }, 1500)
}

let replaying = false
let bootId = null

async function onWelcome (msg) {
  set({ active: msg.runs || [] })
  set({ fallback: !!msg.fallback, limits: msg.limits || null, system: msg.system || null, adb: msg.adb || null })
  send({ type: 'visibility', visible: document.visibilityState === 'visible' })
  if (state.phone.open) send({ type: 'screen', on: true })
  call('config_get').then(c => set({ snippets: c.snippets || [] }), () => {})
  const chat = state.chat
  const fresh = state.lastSeq === 0 || msg.gap
  const restarted = bootId !== null && msg.bootId !== bootId
  bootId = msg.bootId
  const active = findRun(msg.runs, chat)
  if (active && active.chatId !== chat.chatId) setChat({ chatId: active.chatId })
  if (!active && chat.running) {
    if (restarted) {
      // The server has no turn for this chat because it restarted mid-turn.
      setChat(c => ({ running: false, runId: null, step: '', items: [...c.items, { kind: 'error', text: 'This turn stopped because the server restarted. Send the prompt again.' }] }))
    } else if (msg.gap) {
      // The turn ended while the app was away for too long to replay it. The history has the reply.
      setChat({ running: false, runId: null, step: '' })
    }
    // Otherwise the replayed events include the end of the turn.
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

// The run for this chat: same chat, or the same Claude Code session opened from another chat.
function findRun (runs, chat) {
  return runs.find(r => r.chatId === chat.chatId) || (chat.sessionId ? runs.find(r => r.sessionId === chat.sessionId) : null)
}

async function loadHistory (sessionId, cutAtPrompt) {
  setChat({ loading: true })
  try {
    const h = await call('session_history', { sessionId })
    let items = h.items.map(it => (it.kind === 'user' ? { ...it, ...splitAttached(it.text) } : it))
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
      if (!(last && last.kind === 'user' && last.text === ev.text)) items.push({ kind: 'user', text: ev.text, images: ev.attachments || [] })
      setChat({ items, runId: ev.runId, running: true, startedAt: ev.ts, step: 'Starting Claude Code' })
      return
    }
    case 'user_inject':
      // A prompt sent while the turn ran. It shows where Claude got it.
      closeOpenText(items)
      items.push({ kind: 'user', text: ev.text, images: ev.attachments || [] })
      setChat({ items, queue: (chat.queue || []).filter(q => q.id !== ev.clientId) })
      return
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
      if (idx >= 0) items[idx] = { ...items[idx], result: ev.content, isError: ev.isError, image: !!ev.image, status: ev.isError ? 'failed' : 'done' }
      setChat({ items })
      return
    }
    case 'tool_patch': {
      // What a shell command changed, found by diffing the repo before and after it.
      const idx = items.findIndex(i => i.kind === 'tool' && i.id === ev.id)
      if (idx >= 0) items[idx] = { ...items[idx], patch: ev.patch }
      setChat({ items })
      return
    }
    case 'permission_request':
      if (!state.pending.some(p => p.requestId === ev.requestId)) set({ pending: [...state.pending, ev] })
      return
    case 'permission_resolved':
      set({ pending: state.pending.filter(p => p.requestId !== ev.requestId) })
      return
    case 'result':
      closeOpenText(items)
      // A stopped turn ends with an error result. Say Stopped rather than Turn failed.
      if (chat.stopping) items.push({ kind: 'meta', text: 'Stopped · ' + costLine(ev), isError: false })
      else items.push({ kind: 'meta', text: costLine(ev), isError: ev.isError })
      setChat({ failed: !!ev.isError, items, total: ev.total || chat.total, sessionId: ev.sessionId || chat.sessionId })
      saveChatRef()
      return
    case 'error':
      closeOpenText(items)
      items.push({ kind: 'error', text: ev.message })
      setChat({ items, failed: true })
      return
    case 'turn_end': {
      closeOpenText(items)
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'tool' && items[i].status === 'running') items[i] = { ...items[i], status: 'stopped' }
      }
      // Send now on a queued prompt stops the turn and wants that prompt sent anyway.
      const pause = (chat.stopping || chat.failed) && !chat.sendAfterStop
      setChat({ items, running: false, runId: null, step: '', stopping: false, sendAfterStop: false, queuePaused: pause && (chat.queue || []).length > 0 })
      set({ pending: state.pending.filter(p => p.runId !== ev.runId) })
      // Queued prompts go on their own, unless the turn was stopped or failed, for example on a
      // usage limit. Then they wait for Send next.
      if (!pause && (state.chat.queue || []).length) { sendNextQueued(); return }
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

// The server marks turn ends and approval requests that need a notification with a key. The
// app shows it, for any chat, and tells the server, which otherwise posts one itself.
export const notifier = { show: null }
const noted = new Set()
async function notifyFor (ev) {
  if (!ev.note || noted.has(ev.note) || replaying || document.visibilityState === 'visible') return
  noted.add(ev.note)
  const own = ev.chatId === state.chat.chatId
  const title = ev.type === 'turn_end' ? 'Claude finished' : 'Claude is waiting for your approval'
  const body = ev.type === 'turn_end' ? (own ? lastReply(state.chat.items) : ev.noteText || '') : approvalText(ev)
  if (notifier.show && await notifier.show(title, body)) send({ type: 'notified', key: ev.note })
}

// ---- Actions
export function go (screen) {
  set({ screen })
}

export function openProject (cwd) {
  if (state.share) {
    state.draft = state.share
    set({ share: null, draftVersion: (state.draftVersion || 0) + 1 })
  }
  set({ chat: emptyChat(cwd), pending: [], screen: 'chat', attachments: [] })
  saveChatRef()
}

export function newChat () {
  openProject(state.chat.cwd)
}

export function openSession (s) {
  set({ chat: { ...emptyChat(s.cwd), chatId: s.id, sessionId: s.id }, pending: [], screen: 'chat' })
  saveChatRef()
  call('runs').then(async r => {
    const active = findRun(r.runs, state.chat)
    await loadHistory(s.id, active ? active.text : null)
    if (!active || state.chat.sessionId !== s.id) return
    // This session is running in another chat: follow that turn here.
    setChat({ chatId: active.chatId, runId: active.runId, running: true, startedAt: active.startedAt, step: active.step })
    saveChatRef()
    set({ pending: r.pending.filter(p => p.chatId === active.chatId) })
    replaying = true
    send({ type: 'replay', runId: active.runId })
    setTimeout(() => { replaying = false }, 1500)
  }, () => loadHistory(s.id, null))
}

// Sends a prompt, or queues it while a turn is running. Returns true when the prompt box can be cleared.
export function sendPrompt (text) {
  const attachments = state.attachments.slice()
  text = text.trim()
  // Images alone are a prompt too.
  if (!text && !attachments.length) return false
  const c = state.chat
  if (c.running || (c.queue || []).length) {
    const id = uid()
    setChat({ queue: [...(c.queue || []), { id, text, attachments }] })
    set({ attachments: [] })
    // While a turn runs, the prompt goes into it. Claude reads it after its current tool call.
    if (c.running) {
      injectQueued(id)
      return true
    }
    if (c.queuePaused) return true
    if (!c.running) sendNextQueued()
    return true
  }
  return startPrompt(text, attachments)
}

function startPrompt (text, attachments) {
  const c = state.chat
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
  setChat({ items: [...c.items, { kind: 'user', text, images: attachments }], running: true, startedAt: Date.now(), step: 'Starting Claude Code', stopping: false, failed: false, queuePaused: false })
  // Images sent with this prompt leave the composer. Ones attached later stay.
  set({ attachments: state.attachments.filter(p => !attachments.includes(p)) })
  askNotifyPermission()
  return true
}

export function interrupt () {
  if (state.chat.runId) send({ type: 'interrupt', runId: state.chat.runId })
  setChat({ stopping: true })
}

// Sends the first queued prompt. Called when a turn ends, or by the Send next button.
export function sendNextQueued () {
  const c = state.chat
  if (c.running || !(c.queue || []).length) return
  const [next, ...rest] = c.queue
  setChat({ queue: rest, queuePaused: false })
  if (!startPrompt(next.text, next.attachments)) setChat({ queue: [next, ...state.chat.queue], queuePaused: true })
}

// Adds a queued prompt to the running turn. It leaves the queue when the server says it is in.
// If the turn cannot take it, for example with claude -p, it stays queued for after the turn.
function injectQueued (id) {
  const c = state.chat
  const q = (c.queue || []).find(x => x.id === id)
  if (!q || !c.running || c.stopping || !c.runId) return false
  return send({ type: 'inject', runId: c.runId, clientId: id, text: q.text, attachments: q.attachments })
}

// Sends a queued prompt right away. A running turn takes it in. If it cannot, the turn is
// stopped first and the prompt goes as soon as that turn ends.
export function sendQueuedNow (id) {
  const c = state.chat
  const q = (c.queue || []).find(x => x.id === id)
  if (!q) return
  setChat({ queue: [q, ...c.queue.filter(x => x.id !== id)] })
  if (c.running && !q.injectFailed && injectQueued(id)) return
  if (c.running) {
    setChat({ sendAfterStop: true })
    if (!c.stopping) interrupt()
  } else {
    sendNextQueued()
  }
}

export function removeQueued (id) {
  setChat({ queue: (state.chat.queue || []).filter(q => q.id !== id) })
}

// Takes a queued prompt out of the queue and puts it back in the prompt box, with its images.
export function editQueued (id) {
  const q = (state.chat.queue || []).find(x => x.id === id)
  if (!q) return
  removeQueued(id)
  const d = (state.draft || '').trim()
  state.draft = d ? q.text + '\n\n' + d : q.text
  set({ attachments: [...q.attachments, ...state.attachments.filter(p => !q.attachments.includes(p))], draftVersion: (state.draftVersion || 0) + 1 })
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

// Asked on the first prompt, because Chrome only shows the question after a tap.
function askNotifyPermission () {
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {})
}

export function insertIntoDraft (text) {
  const d = state.draft || ''
  state.draft = d && !/\s$/.test(d) ? d + ' ' + text : d + text
  set({ draftVersion: (state.draftVersion || 0) + 1 })
}

export async function attachImage (file) {
  const data = await new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(new Error('The image could not be read.'))
    r.readAsDataURL(file)
  })
  const saved = await call('upload', { cwd: state.chat.cwd, name: file.name, type: file.type, data })
  remember(state.chat.cwd + '\0' + saved.path, Promise.resolve(URL.createObjectURL(file)))
  set({ attachments: [...state.attachments, saved.path] })
}

// Attached images and tool images, fetched once and kept as blob URLs. Only the most recent
// ones are kept, so a long session does not hold every image in memory.
const images = new Map()
const MAX_IMAGES = 60
function remember (key, p) {
  images.set(key, p)
  while (images.size > MAX_IMAGES) {
    const [oldKey, oldUrl] = images.entries().next().value
    images.delete(oldKey)
    // An image already on screen stays drawn after its URL is revoked.
    oldUrl.then(u => setTimeout(() => URL.revokeObjectURL(u), 30000), () => {})
  }
}
export function imageUrl (cwd, rel) {
  const key = cwd + '\0' + rel
  if (!images.has(key)) {
    const p = call('image', { cwd, path: rel }).then(r => {
      const bytes = Uint8Array.from(atob(r.data), ch => ch.charCodeAt(0))
      return URL.createObjectURL(new Blob([bytes], { type: r.type }))
    })
    p.catch(() => images.delete(key))
    remember(key, p)
  }
  return images.get(key)
}

// An image a tool gave Claude, such as a screenshot it read, by tool use id.
export function toolImageUrl (sessionId, id) {
  const key = 'tool\0' + id
  if (!images.has(key)) {
    const p = call('tool_image', { sessionId, id }).then(r => {
      const bytes = Uint8Array.from(atob(r.data), ch => ch.charCodeAt(0))
      return URL.createObjectURL(new Blob([bytes], { type: r.type }))
    })
    p.catch(() => images.delete(key))
    remember(key, p)
  }
  return images.get(key)
}

export function makeFolder (parent, name) {
  return call('make_folder', { parent, name })
}

export function renameFolder (p, name) {
  return call('rename_folder', { path: p, name })
}

export function deleteFolder (p) {
  return call('delete_folder', { path: p })
}

export function removeAttachment (p) {
  set({ attachments: state.attachments.filter(x => x !== p) })
}

export function setScreen (patch) {
  const next = { ...state.phone, ...patch }
  if (patch.open !== undefined && patch.open !== state.phone.open) {
    send({ type: 'screen', on: patch.open })
    if (!patch.open) next.full = false
  }
  sessionStorage.setItem('cc-gui-screen', next.open ? '1' : '0')
  set({ phone: next })
}

export function saveSnippets (snippets) {
  return call('config_set', { snippets }).then(c => set({ snippets: c.snippets || [] }))
}

// Text shared from another app arrives as /share?title=...&text=...&url=...
export function takeShare () {
  if (location.pathname !== '/share') return
  const q = new URLSearchParams(location.search)
  const text = [q.get('title'), q.get('text'), q.get('url')].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n')
  history.replaceState(null, '', '/' + location.hash)
  if (!text) return
  if (state.chat.cwd) {
    state.chat = { ...emptyChat(state.chat.cwd) }
    state.draft = text
    set({ screen: 'chat', pending: [], draftVersion: (state.draftVersion || 0) + 1 })
  } else {
    set({ share: text, screen: 'projects' })
  }
}
