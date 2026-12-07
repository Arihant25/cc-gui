import { useEffect, useState } from 'preact/hooks'
import { call, go, insertIntoDraft, useStore, imageUrl } from '../store.js'
import { Header } from '../components/Header.jsx'
import { Row } from '../components/Row.jsx'
import { CodeBlock } from '../components/CodeBlock.jsx'
import { ConnBanner } from '../components/Banner.jsx'
import { langFromPath } from '../syntax.js'
import { baseName, middle } from '../util.js'

function bytes (n) {
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB'
  if (n >= 1024) return Math.round(n / 1024) + ' kB'
  return n + ' B'
}

const IMAGE = /\.(png|jpe?g|webp|gif|avif|bmp|ico|svg|heic)$/i

// An image file, loaded through the server and shown at its own size, up to the screen width.
function ImageView ({ cwd, path }) {
  const [src, setSrc] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    imageUrl(cwd, path).then(u => { if (live) setSrc(u) }, e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [cwd, path])
  if (error) return <p class="secondary">{error}</p>
  if (!src) return <p class="meta">Loading the image.</p>
  return <img class="file-image" src={src} alt={baseName(path)} onError={() => setError("Chrome can't show this image format.")} />
}

export function Files () {
  const s = useStore()
  const cwd = s.chat.cwd
  const [dir, setDir] = useState('')
  const [list, setList] = useState(null)
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => {
    if (s.conn !== 'open') return
    setList(null)
    call('files', { cwd, path: dir }).then(r => { setList(r); setError('') }, e => setError(e.message))
  }, [dir, s.conn])

  const open = async rel => {
    try {
      setFile(await call('file', { cwd, path: rel }))
    } catch (e) {
      setError(e.message)
    }
  }

  const mention = rel => {
    insertIntoDraft('@' + rel)
    setNote(`Added @${rel} to the prompt.`)
  }

  if (file) {
    return (
      <div class="screen">
        <Header title={middle(baseName(file.path), 40)} sub={`${file.path} · ${bytes(file.size)}`} onBack={() => setFile(null)} backLabel="Back to the folder" />
        <div class="scroll pad">
          {IMAGE.test(file.path)
            ? <ImageView cwd={cwd} path={file.path} />
            : file.binary
              ? <p class="secondary">This is a binary file, so it is not shown.</p>
              : <CodeBlock code={file.text} lang={langFromPath(file.path)} label={langFromPath(file.path) || 'text'} />}
          {file.truncated && !IMAGE.test(file.path) && <p class="meta">Only the first 512 kB is shown.</p>}
        </div>
      </div>
    )
  }

  const parent = dir.split('/').slice(0, -1).join('/')
  return (
    <div class="screen">
      <Header title="Files" sub={dir ? `${baseName(cwd)}/${dir}` : baseName(cwd)} onBack={() => go('chat')} backLabel="Back to the chat" />
      <ConnBanner />
      <p class="meta pad">Tap a file to read it. Press and hold a file to add @path to your prompt.</p>
      {note && <p class="secondary pad" role="status">{note}</p>}
      <div class="scroll">
        {error && <p class="pad msg-error">{error}</p>}
        <ul class="list">
          {dir && <li><Row title="Up one folder" sub={parent || baseName(cwd)} onClick={() => setDir(parent)} /></li>}
          {list && list.entries.map(e => {
            const rel = dir ? dir + '/' + e.name : e.name
            return (
              <li key={e.name}>
                {e.dir
                  ? <Row title={e.name + '/'} onClick={() => setDir(rel)} onLongPress={() => mention(rel + '/')} label={`Folder ${e.name}`} />
                  : <Row title={e.name} end={bytes(e.size)} onClick={() => open(rel)} onLongPress={() => mention(rel)} label={`File ${e.name}`} />}
              </li>
            )
          })}
        </ul>
        {list && list.entries.length === 0 && <p class="empty">This folder is empty. Ask Claude to create a file here.</p>}
      </div>
    </div>
  )
}
