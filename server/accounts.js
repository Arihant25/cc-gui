// Saved Claude accounts, so the app can switch the account Claude Code signs in with.
// Claude Code keeps its sign-in in ~/.claude/.credentials.json and the account details in
// ~/.claude.json under oauthAccount. Each saved account is a copy of both, in a file only the
// owner can read. Tokens never leave the server and are never logged.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, execFile } from 'node:child_process'

const HOME = os.homedir()
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude')
const CREDS = path.join(CLAUDE_DIR, '.credentials.json')
const STATE = process.env.CLAUDE_CONFIG_DIR ? path.join(CLAUDE_DIR, '.claude.json') : path.join(HOME, '.claude.json')
const DIR = path.join(HOME, '.config', 'cc-gui', 'accounts')
const LOGIN_DIR = path.join(HOME, '.cache', 'cc-gui')
const LOCAL_CLAUDE = path.join(HOME, '.local', 'bin', 'claude')
const LOGIN_TIMEOUT_MS = 10 * 60 * 1000

const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }

// Writes through a temporary file, so Claude Code never reads half a file.
function writePrivate (file, data) {
  const tmp = file + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, file)
  fs.chmodSync(file, 0o600)
}

const idOf = (accountUuid, orgUuid) => crypto.createHash('sha256').update(`${accountUuid}:${orgUuid}`).digest('hex').slice(0, 16)

// What the app shows for an account. No tokens.
function describe (p) {
  const a = p.account || {}
  const o = p.creds && p.creds.claudeAiOauth
  return {
    id: p.id,
    email: a.emailAddress || '',
    name: a.displayName || a.fullName || '',
    org: a.organizationName || '',
    plan: (o && o.subscriptionType) || a.billingType || ''
  }
}

function profileFrom (creds, account) {
  const o = creds && creds.claudeAiOauth
  if (!o || !o.refreshToken) return null
  const accountUuid = (account && account.accountUuid) || o.accountUuid || ''
  const orgUuid = (account && account.organizationUuid) || o.organizationUuid || ''
  if (!accountUuid) return null
  return { id: idOf(accountUuid, orgUuid), creds, account: account || null, savedAt: Date.now() }
}

function currentProfile () {
  const state = readJson(STATE)
  return profileFrom(readJson(CREDS), state && state.oauthAccount)
}

function saveProfile (p) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 })
  writePrivate(path.join(DIR, p.id + '.json'), p)
}

function savedProfiles () {
  let names = []
  try { names = fs.readdirSync(DIR).filter(n => /^[0-9a-f]{16}\.json$/.test(n)) } catch {}
  return names.map(n => readJson(path.join(DIR, n))).filter(p => p && p.id)
}

// Keeps the saved copy of the signed-in account up to date. Claude Code renews its tokens
// now and then, and an old copy would no longer work.
function saveCurrent () {
  const p = currentProfile()
  if (p) saveProfile(p)
  return p
}

export function listAccounts () {
  const cur = saveCurrent()
  const list = savedProfiles().map(describe)
  list.sort((a, b) => a.email.localeCompare(b.email) || a.org.localeCompare(b.org))
  return { current: cur ? cur.id : null, accounts: list, login: login ? { url: login.url } : null }
}

// busy is true while a turn runs. That turn's Claude Code could write its own tokens back
// over the switch, so switching waits.
export function switchAccount (id, busy) {
  if (busy) throw new Error('Wait for the running turn to finish, then switch.')
  if (!/^[0-9a-f]{16}$/.test(String(id))) throw new Error('No such account.')
  const target = readJson(path.join(DIR, id + '.json'))
  if (!target || !target.creds) throw new Error('No such account.')
  saveCurrent()
  writePrivate(CREDS, target.creds)
  const state = readJson(STATE) || {}
  if (target.account) state.oauthAccount = target.account
  else delete state.oauthAccount
  const tmp = STATE + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 })
  fs.renameSync(tmp, STATE)
  return listAccounts()
}

export function removeAccount (id) {
  if (!/^[0-9a-f]{16}$/.test(String(id))) throw new Error('No such account.')
  const cur = currentProfile()
  if (cur && cur.id === id) throw new Error('This is the account Claude Code uses now. Switch to another one first.')
  fs.rmSync(path.join(DIR, id + '.json'), { force: true })
  return listAccounts()
}

// Adding an account runs `claude auth login` in a folder of its own, so the account in use
// stays signed in until the new one works. Claude Code prints a link to open in the browser,
// and the sign-in page then shows a code to paste back.
let login = null

function endLogin () {
  if (!login) return
  clearTimeout(login.timer)
  try { login.child.kill('SIGKILL') } catch {}
  fs.rmSync(login.dir, { recursive: true, force: true })
  login = null
}

export function startLogin ({ console: useConsole } = {}) {
  endLogin()
  fs.mkdirSync(LOGIN_DIR, { recursive: true, mode: 0o700 })
  const dir = fs.mkdtempSync(path.join(LOGIN_DIR, 'login-'))
  const bin = fs.existsSync(LOCAL_CLAUDE) ? LOCAL_CLAUDE : 'claude'
  const args = ['auth', 'login']
  if (useConsole) args.push('--console')
  const child = spawn(bin, args, {
    cwd: dir,
    env: { ...process.env, CLAUDE_CONFIG_DIR: dir, BROWSER: '/bin/true' },
    stdio: ['pipe', 'pipe', 'pipe']
  })
  const me = { child, dir, url: null, out: '', exited: false, code: null }
  login = me
  me.timer = setTimeout(() => { if (login === me) endLogin() }, LOGIN_TIMEOUT_MS)
  child.on('exit', code => { me.exited = true; me.code = code })
  return new Promise((resolve, reject) => {
    const onData = d => {
      me.out = (me.out + d).slice(-4000)
      const m = /https:\/\/\S+/.exec(me.out)
      if (m && !me.url) {
        me.url = m[0]
        resolve({ url: me.url })
      }
    }
    child.stdout.on('data', onData)
    child.stderr.on('data', onData)
    child.on('exit', () => { if (!me.url) { if (login === me) endLogin(); reject(new Error('Claude Code did not start the sign-in.')) } })
    child.on('error', err => { if (login === me) endLogin(); reject(new Error('Could not start claude: ' + err.message)) })
  })
}

export function cancelLogin () {
  endLogin()
  return { ok: true }
}

// Sends the code from the sign-in page. On success the new account is saved and, when no turn
// is running, Claude Code switches to it.
export async function finishLogin (code, busy) {
  const me = login
  if (!me) throw new Error('Start adding an account first.')
  code = String(code || '').trim()
  if (!code) throw new Error('Paste the code from the sign-in page.')
  const before = me.out.length
  me.child.stdin.write(code + '\n')
  const ok = await new Promise(resolve => {
    const t0 = Date.now()
    const tick = () => {
      if (fs.existsSync(path.join(me.dir, '.credentials.json'))) return resolve(true)
      if (me.exited || Date.now() - t0 > 20000) return resolve(false)
      // A wrong code makes Claude Code ask again instead of exiting.
      if (/doesn't look|invalid|error|failed/i.test(me.out.slice(before))) return resolve(false)
      setTimeout(tick, 300)
    }
    tick()
  })
  if (!ok) {
    const said = me.out.slice(before).split('\n').map(s => s.replace(/Paste code here if prompted >/g, '').trim()).filter(Boolean).pop()
    if (me.exited) endLogin()
    throw new Error(said ? 'Sign-in failed: ' + said.slice(0, 200) : 'Sign-in failed. Check the code and try again.')
  }
  // Let Claude Code finish writing the account details.
  await new Promise(resolve => {
    const t0 = Date.now()
    const tick = () => (me.exited || Date.now() - t0 > 4000 ? resolve() : setTimeout(tick, 200))
    tick()
  })
  const creds = readJson(path.join(me.dir, '.credentials.json'))
  let state = readJson(path.join(me.dir, '.claude.json'))
  let account = state && state.oauthAccount
  if (!account) account = await statusAccount(me.dir)
  endLogin()
  const p = profileFrom(creds, account)
  if (!p) throw new Error('Signed in, but Claude Code saved no account. Try again.')
  saveProfile(p)
  if (!busy) return { ...switchAccount(p.id, false), added: p.id, switched: true }
  return { ...listAccounts(), added: p.id, switched: false }
}

// Account details from `claude auth status` when the login left none in its state file.
function statusAccount (dir) {
  const bin = fs.existsSync(LOCAL_CLAUDE) ? LOCAL_CLAUDE : 'claude'
  return new Promise(resolve => {
    execFile(bin, ['auth', 'status', '--json'], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, timeout: 20000 }, (err, out) => {
      if (err) return resolve(null)
      try {
        const s = JSON.parse(out)
        resolve({ emailAddress: s.email || '', organizationName: s.orgName || '', organizationUuid: s.orgId || '', accountUuid: s.accountUuid || s.accountId || '' })
      } catch { resolve(null) }
    })
  })
}
