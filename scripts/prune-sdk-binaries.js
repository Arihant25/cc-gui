// The Agent SDK installs its own copies of Claude Code (about 390 MB each, one per C library).
// cc-gui runs the Claude Code you installed in ~/.local/bin instead, so when that exists the
// bundled copies are removed after npm install. Without it they are kept, and the SDK uses them.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const local = path.join(os.homedir(), '.local', 'bin', 'claude')
if (!fs.existsSync(local)) process.exit(0)
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'node_modules', '@anthropic-ai')
let freed = 0
for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  if (!name.startsWith('claude-agent-sdk-')) continue
  const bin = path.join(dir, name, 'claude')
  try { freed += fs.statSync(bin).size } catch {}
  fs.rmSync(path.join(dir, name), { recursive: true, force: true })
}
if (freed) console.log(`Removed the SDK's bundled Claude Code (${Math.round(freed / 1048576)} MB). cc-gui uses ${local}.`)
