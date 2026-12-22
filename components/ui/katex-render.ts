import katex from 'katex'
import 'katex/dist/katex.min.css'

import { escapeHtml } from '@/lib/utils/escape-html'

/**
 * The katex half of LatexRenderer, kept in its own module so it lands in its own
 * chunk: katex is 74.7KB gzipped and used to ship eagerly on /review and
 * /quizzes/[id] (317KB against a 242KB baseline) for content that is almost
 * never mathematical. LatexRenderer imports this only once `hasLatex` says there
 * is something to render.
 */

function renderMath(latex: string, displayMode: boolean): string {
  try {
    const rendered = katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      errorColor: '#cc0000',
      strict: false,
    })
    return displayMode
      ? `<div class="katex-block my-4">${rendered}</div>`
      : `<span class="katex-inline">${rendered}</span>`
  } catch (error) {
    console.warn('LaTeX render error:', error)
    const source = displayMode ? `$$${latex}$$` : `$${latex}$`
    return `<span class="katex-error">${escapeHtml(source)}</span>`
  }
}

/**
 * Process text and render LaTeX expressions ($...$ inline, $$...$$ block).
 * Everything outside math segments goes into dangerouslySetInnerHTML, so it
 * MUST be HTML-escaped — content is AI-derived from user uploads, and raw
 * `<` both eats text and is an XSS vector.
 */
export function renderLatexInText(text: string): string {
  if (!text) return ''

  const pattern = /\$\$([\s\S]*?)\$\$|\$([^$\n]+?)\$/g
  let html = ''
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    html += escapeHtml(text.slice(lastIndex, match.index))
    const [, block, inline] = match
    html +=
      block !== undefined ? renderMath(block, true) : renderMath(inline, false)
    lastIndex = pattern.lastIndex
  }
  html += escapeHtml(text.slice(lastIndex))

  return html
}
