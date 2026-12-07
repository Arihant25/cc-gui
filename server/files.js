// Read-only access to files inside the current project, and image uploads into <project>/.cc-gui/uploads/.
import fs from 'node:fs'
import path from 'node:path'

const MAX_FILE = 512 * 1024
const HIDDEN = new Set(['.git', 'node_modules', '.cc-gui'])

// Resolves `rel` inside `root`. Throws when the result would leave the project.
function inside (root, rel = '') {
  const base = fs.realpathSync(root)
  const full = path.resolve(base, rel)
  let real = full
  try {
    real = fs.realpathSync(full)
  } catch {}
  if (real !== base && !real.startsWith(base + path.sep)) throw new Error('That path is outside the project.')
  return { base, full: real }
}

export function listDir (cwd, rel) {
  const { base, full } = inside(cwd, rel)
  const entries = fs.readdirSync(full, { withFileTypes: true })
    .filter(e => !HIDDEN.has(e.name))
    .map(e => {
      let size = 0
      const isDir = e.isDirectory() || (e.isSymbolicLink() && safeIsDir(path.join(full, e.name)))
      if (!isDir) {
        try { size = fs.statSync(path.join(full, e.name)).size } catch {}
      }
      return { name: e.name, dir: isDir, size }
    })
    .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
  return { path: path.relative(base, full), entries }
}

function safeIsDir (p) {
  try {
    return fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}

export function readFile (cwd, rel) {
  const { base, full } = inside(cwd, rel)
  const stat = fs.statSync(full)
  if (stat.isDirectory()) throw new Error('That is a folder.')
  if (!stat.isFile()) throw new Error('That is not a regular file, so it cannot be shown.')
  const fd = fs.openSync(full, 'r')
  try {
    const buf = Buffer.alloc(Math.min(stat.size, MAX_FILE))
    fs.readSync(fd, buf, 0, buf.length, 0)
    if (buf.subarray(0, 8000).includes(0)) {
      return { path: path.relative(base, full), size: stat.size, binary: true, text: '' }
    }
    return { path: path.relative(base, full), size: stat.size, binary: false, truncated: stat.size > MAX_FILE, text: buf.toString('utf8') }
  } finally {
    fs.closeSync(fd)
  }
}

const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/heic': '.heic' }

export function saveUpload (cwd, { name, type, data }) {
  const { base } = inside(cwd, '')
  const ext = IMAGE_TYPES[type]
  if (!ext) throw new Error('Only JPEG, PNG, WebP, GIF and HEIC images can be attached.')
  const bytes = Buffer.from(String(data || ''), 'base64')
  if (!bytes.length) throw new Error('The image is empty.')
  if (bytes.length > 15 * 1024 * 1024) throw new Error('The image is larger than 15 MB. Pick a smaller one.')
  const dir = path.join(base, '.cc-gui', 'uploads')
  fs.mkdirSync(dir, { recursive: true })
  // Keep uploads out of the project's git history.
  const ignore = path.join(base, '.cc-gui', '.gitignore')
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n')
  const stem = String(name || 'image').replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40) || 'image'
  const file = path.join(dir, `${Date.now()}-${stem}${ext}`)
  fs.writeFileSync(file, bytes)
  return { path: path.relative(base, file), abs: file }
}

const IMAGE_EXT = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.heic': 'image/heic'
}

// Reads an image inside the project, for attached images in the chat and for the file viewer.
// The app shows it in an <img>, where an SVG's scripts do not run.
export function readImage (cwd, rel) {
  const { full } = inside(cwd, rel)
  const type = IMAGE_EXT[path.extname(full).toLowerCase()]
  if (!type) throw new Error('That is not an image.')
  const stat = fs.statSync(full)
  if (!stat.isFile()) throw new Error('That is not a regular file.')
  if (stat.size > 15 * 1024 * 1024) throw new Error('The image is larger than 15 MB, so it is not shown.')
  return { type, data: fs.readFileSync(full).toString('base64') }
}
