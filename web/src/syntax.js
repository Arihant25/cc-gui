// Code colouring with a small set of registered languages, to keep the bundle small.
import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import python from 'highlight.js/lib/languages/python'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import markdown from 'highlight.js/lib/languages/markdown'
import yaml from 'highlight.js/lib/languages/yaml'
import diff from 'highlight.js/lib/languages/diff'
import kotlin from 'highlight.js/lib/languages/kotlin'
import java from 'highlight.js/lib/languages/java'
import go from 'highlight.js/lib/languages/go'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'

const langs = { javascript, typescript, json, bash, python, css, xml, markdown, yaml, diff, kotlin, java, go, rust, sql }
for (const [name, fn] of Object.entries(langs)) hljs.registerLanguage(name, fn)

const ALIASES = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash',
  py: 'python', html: 'xml', svg: 'xml', md: 'markdown', yml: 'yaml',
  kt: 'kotlin', kts: 'kotlin', rs: 'rust', patch: 'diff', jsonc: 'json'
}

export function langFor (name) {
  const l = String(name || '').toLowerCase().trim().split(/\s+/)[0]
  if (!l) return ''
  const real = ALIASES[l] || l
  return hljs.getLanguage(real) ? real : ''
}

export function langFromPath (p) {
  const m = /\.([a-z0-9]+)$/i.exec(p || '')
  return m ? langFor(m[1]) : ''
}

export const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// Returns safe HTML. Unknown languages are escaped as plain text.
export function colorize (code, lang) {
  const real = langFor(lang)
  if (!real || code.length > 100000) return escapeHtml(code)
  try {
    return hljs.highlight(code, { language: real, ignoreIllegals: true }).value
  } catch {
    return escapeHtml(code)
  }
}
