import { useMemo } from 'preact/hooks'
import { renderMarkdown } from '../markdown.js'
import { copyText } from './CodeBlock.jsx'

export function Markdown ({ text }) {
  const html = useMemo(() => renderMarkdown(text), [text])
  const onClick = async e => {
    const btn = e.target.closest('[data-copy]')
    if (!btn) return
    const pre = btn.closest('.code').querySelector('pre')
    if (pre && await copyText(pre.textContent)) {
      btn.textContent = 'Copied'
      setTimeout(() => { btn.textContent = 'Copy' }, 1500)
    }
  }
  return <div class="md" onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
}
