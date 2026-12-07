import { Icon } from './Icon.jsx'

// Unified diff with old and new line numbers. Added and removed lines carry + and - as well as colour.
// A command's diff can cover several files. Each one after the first gets a heading row.
function parse (patch) {
  const out = []
  const files = []
  let file = ''
  let from = ''
  let a = 0
  let b = 0
  for (const line of String(patch || '').split('\n')) {
    if (line.startsWith('Index:') || line.startsWith('====')) continue
    if (line.startsWith('--- ')) { from = line.slice(4).split('\t')[0].replace(/^a\//, ''); continue }
    if (line.startsWith('+++ ')) {
      const to = line.slice(4).split('\t')[0].replace(/^b\//, '')
      file = to === '/dev/null' ? from + ' (deleted)' : to
      files.push(file)
      if (files.length > 1) out.push({ t: 'hunk', text: file })
      continue
    }
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (h) {
      a = +h[1]
      b = +h[2]
      out.push({ t: 'hunk', text: `Lines from ${b}` })
      continue
    }
    if (line.startsWith('\\')) continue
    if (line.startsWith('+')) out.push({ t: 'add', n1: '', n2: b++, text: line.slice(1) })
    else if (line.startsWith('-')) out.push({ t: 'del', n1: a++, n2: '', text: line.slice(1) })
    else if (line.startsWith(' ')) out.push({ t: 'ctx', n1: a++, n2: b++, text: line.slice(1) })
  }
  if (files.length > 1) {
    file = `${files.length} files`
    out.unshift({ t: 'hunk', text: files[0] })
  }
  return { file, lines: out }
}

// max shows only the first lines, for the preview in the chat. onMore opens the whole diff.
export function Diff ({ patch, max, onMore, label }) {
  const { file, lines } = parse(patch)
  if (!lines.length) return <p class="secondary">No changes to show.</p>
  const adds = lines.filter(l => l.t === 'add').length
  const dels = lines.filter(l => l.t === 'del').length
  // In a preview, skip the first hunk heading and start at the first changed line, with one line of context.
  let shown = lines
  if (max) {
    const first = Math.max(0, lines.findIndex(l => l.t === 'add' || l.t === 'del') - 1)
    shown = lines.slice(first).filter((l, i) => !(i === 0 && l.t === 'hunk')).slice(0, max)
  }
  const more = max && shown.length < lines.length
  return (
    <div class={'diff' + (max ? ' diff-peek' : '')} role="table" aria-label={`Changes to ${file}`}>
      <div class="diff-file">{label || file} · <span class="diff-adds">+{adds}</span> <span class="diff-dels">-{dels}</span></div>
      {shown.map((l, i) => l.t === 'hunk'
        ? <div key={i} class="diff-hunk">{l.text}</div>
        : (
          <div key={i} class={'diff-line' + (l.t === 'add' ? ' diff-add' : l.t === 'del' ? ' diff-del' : '')} role="row">
            <span class="n">{l.n1}</span>
            <span class="n">{l.n2}</span>
            <span class="sign" aria-label={l.t === 'add' ? 'added' : l.t === 'del' ? 'removed' : undefined}>{l.t === 'add' ? '+' : l.t === 'del' ? '-' : ' '}</span>
            <span class="t">{l.text || ' '}</span>
          </div>
          ))}
      {more && onMore && <button type="button" class="diff-more" onClick={onMore}><Icon name="down" size={16} />Show the whole diff</button>}
    </div>
  )
}
