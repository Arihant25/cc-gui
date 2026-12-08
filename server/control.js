// Shows on the phone itself that Claude is controlling it, so it is clear even when cc-gui is
// in the background. While Claude taps, swipes or types through adb, Android's "Show taps"
// draws a dot at every touch and a notification says Claude is using the phone. Both go away a
// while after the last action, or when the turn ends.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const IDLE_MS = 15000
// Notifications posted with `cmd notification post` belong to Android's Shell app. There is no
// shell command to remove one, but force-stopping Shell removes its notifications. Shell has
// nothing else running, so that is safe.
const TAG = 'cc-gui-using'
// The user's own Show taps setting, kept on disk so a restart in the middle still puts it back.
const SAVED = path.join(os.homedir(), '.cache', 'cc-gui', 'show-touches-before')

export function createControl ({ shell }) {
  let active = false
  let timer = null
  let busy = Promise.resolve()
  const queue = fn => { busy = busy.then(fn, fn).catch(() => {}); return busy }

  async function start (project) {
    if (active) return
    active = true
    let before = null
    try { before = fs.readFileSync(SAVED, 'utf8').trim() } catch {}
    if (before == null) {
      const now = await shell('settings get system show_touches')
      before = now == null ? null : (String(now).trim() === '1' ? '1' : '0')
      if (before != null) {
        fs.mkdirSync(path.dirname(SAVED), { recursive: true })
        fs.writeFileSync(SAVED, before)
      }
    }
    await shell('settings put system show_touches 1')
    const text = `Taps, swipes and typing on the screen come from Claude Code${project ? ' in ' + project : ''}. Each touch shows as a dot.`
    const q = v => "'" + String(v).replace(/'/g, "'\\''") + "'"
    await shell(`cmd notification post -S bigtext -t ${q('Claude is using your phone')} ${TAG} ${q(text)}`)
  }

  async function stop () {
    if (!active) return
    active = false
    await shell('am force-stop com.android.shell')
    await restoreTouches()
  }

  async function restoreTouches () {
    let before
    try { before = fs.readFileSync(SAVED, 'utf8').trim() } catch { return }
    const ok = await shell(`settings put system show_touches ${before === '1' ? 1 : 0}`)
    if (ok != null) fs.rmSync(SAVED, { force: true })
  }

  return {
    // Called for each tap, swipe, key or text Claude sends to the phone.
    action (project) {
      clearTimeout(timer)
      timer = setTimeout(() => queue(stop), IDLE_MS)
      queue(() => start(project))
    },
    // Called when a turn ends.
    end () {
      clearTimeout(timer)
      queue(stop)
    },
    // After a restart, puts back a Show taps setting that a stopped server left on.
    recover () {
      queue(restoreTouches)
    }
  }
}
