// The token is a random 32-byte value in ~/.config/cc-gui/token. Sockets must send it and come from our own origin.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CONFIG_DIR, ensureConfigDir } from './config.js'

const TOKEN_FILE = path.join(CONFIG_DIR, 'token')

export function loadOrCreateToken () {
  ensureConfigDir()
  try {
    const t = fs.readFileSync(TOKEN_FILE, 'utf8').trim()
    if (/^[0-9a-f]{64}$/.test(t)) return { token: t, created: false }
  } catch {}
  const token = crypto.randomBytes(32).toString('hex')
  fs.writeFileSync(TOKEN_FILE, token + '\n', { mode: 0o600 })
  return { token, created: true }
}

export function tokenMatches (expected, given) {
  if (typeof given !== 'string' || given.length !== expected.length) return false
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}

export function allowedOrigin (port) {
  return `http://127.0.0.1:${port}`
}

// Checks an upgrade request. Returns null when it is allowed, or a short reason when it is not.
export function checkUpgrade (req, token, port) {
  if (req.headers.origin !== allowedOrigin(port)) return 'bad origin'
  const url = new URL(req.url, allowedOrigin(port))
  if (url.pathname !== '/ws') return 'bad path'
  if (!tokenMatches(token, url.searchParams.get('t'))) return 'bad token'
  return null
}
