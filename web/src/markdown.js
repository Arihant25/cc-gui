// Markdown to safe HTML. Raw HTML in the text is shown as text, and only http, https and mailto links work.
import { Marked } from 'marked'
import { colorize, escapeHtml } from './syntax.js'

export function codeBlockHtml (text, lang) {
  const name = String(lang || '').split(/\s+/)[0] || 'text'
  return `<div class="code"><div class="code-head"><span>${escapeHtml(name)}</span>` +
    '<button type="button" class="btn btn-quiet btn-small" data-copy>Copy</button></div>' +
    `<pre><code>${colorize(text, name)}</code></pre></div>`
}

const md = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    html ({ text }) { return escapeHtml(text) },
    code ({ text, lang }) { return codeBlockHtml(text, lang) },
    link ({ href, tokens }) {
      const inner = this.parser.parseInline(tokens)
      if (!/^(https?:|mailto:)/i.test(href || '')) return inner
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
    },
    image ({ text }) { return escapeHtml(text || '') }
  }
})

export function renderMarkdown (text) {
  try {
    return md.parse(String(text || ''))
  } catch {
    return `<p>${escapeHtml(text)}</p>`
  }
}
