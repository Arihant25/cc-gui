// Runs one turn of Claude Code and turns its messages into the app's events.
// The Agent SDK is the normal path. If it cannot load, turns go through `claude -p` instead.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createTwoFilesPatch } from 'diff'
import { clip } from './sessions.js'
import { beforeCommand, afterCommand, savePatch } from './gitsnap.js'
import { imagesIn, saveToolImage } from './toolimages.js'

const LOCAL_CLAUDE = path.join(os.homedir(), '.local', 'bin', 'claude')
const MODES = new Set(['bypassPermissions', 'default', 'acceptEdits', 'plan'])
export const DEFAULT_MODE = 'bypassPermissions'

let sdk = null
let sdkError = null
export async function loadSdk () {
  try {
    sdk = await import('@anthropic-ai/claude-agent-sdk')
  } catch (err) {
    sdkError = err
    console.log('Agent SDK did not load, so turns use claude -p and approvals are off:', err.message)
  }
  return !!sdk
}
export const usingFallback = () => !sdk

function claudePath () {
  return fs.existsSync(LOCAL_CLAUDE) ? LOCAL_CLAUDE : 'claude'
}

export function safeMode (mode) {
  return MODES.has(mode) ? mode : DEFAULT_MODE
}

// Unified diff for an edit tool call, read against the file as it is now.
const MAX_PATCH_INPUT = 400 * 1024
const HARD_STOP_MS = 10000

export function editPatch (tool, input, cwd) {
  try {
    if (!input || typeof input.file_path !== 'string') return null
    const file = path.resolve(cwd || '/', input.file_path)
    let before = ''
    try {
      const st = fs.statSync(file)
      // Skip the diff for huge or special files instead of reading them into memory.
      if (!st.isFile() || st.size > MAX_PATCH_INPUT) return null
      before = fs.readFileSync(file, 'utf8')
    } catch {}
    let after
    if (tool === 'Write') {
      after = String(input.content ?? '')
    } else if (tool === 'Edit' || tool === 'MultiEdit') {
      const edits = tool === 'Edit' ? [input] : (input.edits || [])
      after = before
      for (const e of edits) {
        const from = String(e.old_string ?? '')
        const to = String(e.new_string ?? '')
        if (!from) {
          after = to + after
        } else if (e.replace_all) {
          after = after.split(from).join(to)
        } else if (after.includes(from)) {
          after = after.replace(from, () => to)
        } else {
          // The text is not in the file (yet). Show the change on its own.
          return createTwoFilesPatch(input.file_path, input.file_path, from, to, '', '', { context: 3 })
        }
      }
    } else {
      return null
    }
    if (before.length > 400000 || after.length > 400000) return null
    return createTwoFilesPatch(input.file_path, input.file_path, before, after, '', '', { context: 3 })
  } catch {
    return null
  }
}

export function attachmentNote (attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return ''
  return '\n\nAttached files:\n' + attachments.map(p => '- ' + p).join('\n')
}

// Normalises SDK and stream-json messages. Both use the same message shapes.
function makeNormaliser (emit, cwd) {
  let streamedText = false
  return function handle (m) {
    if (m.type === 'system' && m.subtype === 'init') {
      emit({ type: 'session', sessionId: m.session_id, model: m.model, mode: m.permissionMode })
      return
    }
    if (m.type === 'rate_limit_event') {
      emit({ type: 'rate_limit', info: m.rate_limit_info })
      return
    }
    if (m.parent_tool_use_id) return // subagent traffic stays out of the main chat
    if (m.type === 'stream_event') {
      const ev = m.event
      if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') {
        streamedText = true
        emit({ type: 'text_delta', text: ev.delta.text })
      } else if (ev.type === 'content_block_start' && ev.content_block && ev.content_block.type === 'tool_use') {
        emit({ type: 'step', label: 'Preparing ' + ev.content_block.name })
      } else if (ev.type === 'message_start') {
        emit({ type: 'step', label: 'Waiting for the model' })
      }
      return
    }
    if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
      for (const b of m.message.content) {
        if (b.type === 'text' && !streamedText && b.text) emit({ type: 'text_delta', text: b.text })
        if (b.type === 'tool_use') {
          emit({ type: 'tool_use', id: b.id, name: b.name, input: b.input, patch: editPatch(b.name, b.input, cwd) })
        }
      }
      streamedText = false
      return
    }
    if (m.type === 'user' && m.message && Array.isArray(m.message.content)) {
      for (const b of m.message.content) {
        if (b.type !== 'tool_result') continue
        let text = b.content
        if (Array.isArray(text)) text = text.map(x => (x.type === 'text' ? x.text : '[image]')).join('\n')
        // An image the tool gave Claude, such as a screenshot it read, is kept to show in the chat.
        const [img] = imagesIn(b.content)
        if (img) saveToolImage(b.tool_use_id, img)
        emit({ type: 'tool_result', id: b.tool_use_id, content: clip(String(text ?? '')), isError: !!b.is_error, image: !!img })
      }
      return
    }
    if (m.type === 'result') {
      const u = m.usage || {}
      emit({
        type: 'result',
        sessionId: m.session_id,
        isError: !!m.is_error || m.subtype !== 'success',
        subtype: m.subtype,
        cost: m.total_cost_usd || 0,
        tokensIn: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
        tokensOut: u.output_tokens || 0,
        durationMs: m.duration_ms || 0
      })
    }
  }
}

// Starts a turn. `ask` is called for each tool that needs approval and resolves to a PermissionResult.
// Returns { interrupt, setMode, inject, done } where done resolves when the turn ends. inject adds a
// prompt to the running turn and returns false when the turn can no longer take one.
export function startTurn ({ text, cwd, sessionId, attachments, mode, model, beforeTool }, emit, ask) {
  const prompt = text + attachmentNote(attachments)
  const handle = makeNormaliser(emit, cwd)
  mode = safeMode(mode)
  if (sdk) return startSdkTurn({ prompt, cwd, sessionId, mode, model, beforeTool }, handle, emit, ask)
  return startCliTurn({ prompt, cwd, sessionId, mode, model }, handle, emit)
}

// The prompts of an SDK turn. The first one starts the turn. Ones added while it runs are folded in
// by Claude Code between tool calls, or run right after the reply when no tool call is left.
function promptStream () {
  const queue = []
  let wake = null
  let closed = false
  const poke = () => { if (wake) { wake(); wake = null } }
  return {
    push (text) {
      if (closed) return null
      const uuid = crypto.randomUUID()
      queue.push({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, priority: 'next', uuid })
      poke()
      return uuid
    },
    close () { closed = true; poke() },
    async * [Symbol.asyncIterator] () {
      for (;;) {
        if (queue.length) yield queue.shift()
        else if (closed) return
        else await new Promise(resolve => { wake = resolve })
      }
    }
  }
}

function startSdkTurn ({ prompt, cwd, sessionId, mode, model, beforeTool }, handle, emit, ask) {
  const abort = new AbortController()
  const input = promptStream()
  // Prompts sent to Claude Code that no result has answered yet. The input stays open until
  // every one is answered, so the turn ends after its last reply.
  const waiting = new Set([input.push(prompt)])
  const options = {
    cwd,
    permissionMode: mode,
    includePartialMessages: true,
    abortController: abort,
    pathToClaudeCodeExecutable: fs.existsSync(LOCAL_CLAUDE) ? LOCAL_CLAUDE : undefined,
    settingSources: ['user', 'project', 'local'],
    // Skip approvals is the default mode. Claude Code refuses it as root unless IS_SANDBOX is set.
    allowDangerouslySkipPermissions: true,
    env: { ...process.env, IS_SANDBOX: '1' },
    canUseTool: (toolName, input, opts) => ask(toolName, input, opts),
    // Shell commands can change files too. Record the repos before each one and diff them after.
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [commandStarts] }, { hooks: [toolStarts] }],
      PostToolUse: [{ matcher: 'Bash', hooks: [commandEnds] }],
      PostToolUseFailure: [{ matcher: 'Bash', hooks: [commandEnds] }]
    }
  }
  // Lets the server act before a tool runs, for example to show that Claude is about to use the phone.
  async function toolStarts (input) {
    if (beforeTool && input && input.tool_name) {
      try { await beforeTool(input.tool_name, input.tool_input) } catch {}
    }
    return {}
  }
  async function commandStarts (input) {
    if (input && input.tool_use_id) await beforeCommand(input.tool_use_id, input.tool_input && input.tool_input.command, input.cwd || cwd)
    return {}
  }
  async function commandEnds (input) {
    if (input && input.tool_use_id) {
      const patch = await afterCommand(input.tool_use_id)
      if (patch) {
        emit({ type: 'tool_patch', id: input.tool_use_id, patch })
        savePatch(input.session_id, input.tool_use_id, patch)
      }
    }
    return {}
  }
  if (sessionId) options.resume = sessionId
  if (model) options.model = model
  const q = sdk.query({ prompt: input, options })
  let gotResult = false
  let stopped = false
  const done = (async () => {
    try {
      for await (const m of q) {
        if (m.type === 'result') {
          gotResult = true
          const answered = Array.isArray(m.user_message_uuids) ? m.user_message_uuids : [m.user_message_uuid]
          for (const id of answered) waiting.delete(id)
          // Older Claude Code versions do not list the prompts a result answered. Then the count of
          // prompts still queued says whether more replies follow.
          if (!Array.isArray(m.user_message_uuids) && !(m.queued_turn_count > 0)) waiting.clear()
          if (stopped || waiting.size === 0) input.close()
          handle(m)
          // After Stop, prompts added to the turn must not start another reply.
          if (stopped) {
            abort.abort()
            break
          }
          continue
        }
        handle(m)
      }
    } catch (err) {
      // After a failed result, such as a usage limit, the SDK also throws the same message. The
      // chat already shows it, so only report errors that end a turn before its result.
      if (!abort.signal.aborted && !gotResult && !stopped) emit({ type: 'error', message: 'Claude Code stopped with an error: ' + err.message })
    } finally {
      input.close()
    }
  })()
  return {
    inject: text => {
      if (stopped) return false
      const id = input.push(text)
      if (id) waiting.add(id)
      return !!id
    },
    interrupt: async () => {
      stopped = true
      input.close()
      // If the turn has not ended shortly after the interrupt, for example because a tool hangs,
      // abort it so the chat does not stay on Stopping forever.
      const hard = setTimeout(() => abort.abort(), HARD_STOP_MS)
      done.finally(() => clearTimeout(hard))
      try {
        await q.interrupt()
      } catch {
        abort.abort()
      }
    },
    setMode: m => q.setPermissionMode(safeMode(m)).catch(() => {}),
    done
  }
}

function startCliTurn ({ prompt, cwd, sessionId, mode, model }, handle, emit) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-mode', mode]
  if (sessionId) args.push('--resume', sessionId)
  if (model) args.push('--model', model)
  if (mode === 'bypassPermissions') args.push('--dangerously-skip-permissions')
  const child = spawn(claudePath(), args, { cwd, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, IS_SANDBOX: '1' } })
  child.stdin.end(prompt)
  let buf = ''
  let gotResult = false
  child.stdout.on('data', chunk => {
    buf += chunk
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      if (!line.trim()) continue
      try {
        const m = JSON.parse(line)
        if (m.type === 'result') gotResult = true
        handle(m)
      } catch {}
    }
  })
  let stderr = ''
  child.stderr.on('data', d => { stderr = (stderr + d).slice(-2000) })
  const done = new Promise(resolve => {
    child.on('close', code => {
      if (code && code !== 130 && !child.killed && !gotResult) emit({ type: 'error', message: `claude exited with code ${code}. ${stderr.trim().split('\n').pop() || ''}` })
      resolve()
    })
    child.on('error', err => {
      emit({ type: 'error', message: 'Could not start claude: ' + err.message })
      resolve()
    })
  })
  return {
    interrupt: async () => {
      child.kill('SIGINT')
      const hard = setTimeout(() => { if (child.exitCode === null) child.kill('SIGKILL') }, HARD_STOP_MS)
      done.finally(() => clearTimeout(hard))
    },
    setMode: () => {},
    inject: () => false,
    done
  }
}

export function sdkLoadError () {
  return sdkError ? sdkError.message : null
}
