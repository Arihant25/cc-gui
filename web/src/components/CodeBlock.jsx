import { useState } from 'preact/hooks'
import { colorize } from '../syntax.js'
import { Button } from './Button.jsx'

export async function copyText (text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Older WebViews, or no clipboard permission: fall back to a hidden textarea.
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(ta)
    ta.select()
    let ok = false
    try { ok = document.execCommand('copy') } catch {}
    ta.remove()
    return ok
  }
}

// Same markup as code blocks inside Markdown, so both look the same.
export function CodeBlock ({ code, lang, label }) {
  const [copied, setCopied] = useState(false)
  const text = String(code ?? '')
  return (
    <div class="code">
      <div class="code-head">
        <span>{label || lang || 'text'}</span>
        <Button kind="quiet" small icon={copied ? 'check' : 'copy'} onClick={async () => { if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 1500) } }}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre><code dangerouslySetInnerHTML={{ __html: colorize(text, lang) }} /></pre>
    </div>
  )
}
