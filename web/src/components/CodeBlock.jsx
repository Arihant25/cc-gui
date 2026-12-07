import { useState } from 'preact/hooks'
import { colorize } from '../syntax.js'
import { Button } from './Button.jsx'

export async function copyText (text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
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
        <Button kind="quiet" small onClick={async () => { if (await copyText(text)) { setCopied(true); setTimeout(() => setCopied(false), 1500) } }}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre><code dangerouslySetInnerHTML={{ __html: colorize(text, lang) }} /></pre>
    </div>
  )
}
