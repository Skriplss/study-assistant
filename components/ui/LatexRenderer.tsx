'use client'

import { useEffect, useMemo, useState } from 'react'

import { escapeHtml } from '@/lib/utils/escape-html'

interface LatexRendererProps {
  content: string
  className?: string
}

/**
 * Check if text contains LaTeX expressions
 */
export function hasLatex(text: string): boolean {
  if (!text) return false
  return /\$\$[\s\S]*?\$\$|\$[^\$\n]+?\$/.test(text)
}

/**
 * Render text that MAY contain LaTeX.
 *
 * katex (74.7KB gzipped) is loaded only when `hasLatex` finds math to render —
 * it used to be a static import, so every quiz and review page paid for it
 * whether or not a single question contained a formula. Plain text renders
 * synchronously on the first paint either way; math swaps in when the chunk
 * lands, and falls back to escaped source if it never does.
 */
export function LatexRenderer({ content, className = '' }: LatexRendererProps) {
  // Memoized so a parent re-render (e.g. selecting a quiz option) doesn't
  // re-scan and re-render every instance.
  const plain = useMemo(() => escapeHtml(content || ''), [content])
  const needsMath = useMemo(() => hasLatex(content), [content])

  const [math, setMath] = useState<string | null>(null)

  useEffect(() => {
    if (!needsMath) {
      setMath(null)
      return
    }

    let cancelled = false
    import('./katex-render')
      .then(({ renderLatexInText }) => {
        if (!cancelled) setMath(renderLatexInText(content))
      })
      .catch((error) => {
        // Chunk failed to load, or katex threw — the escaped source is still
        // readable, which beats an empty box.
        console.error('LaTeX rendering error:', error)
        if (!cancelled) setMath(null)
      })

    return () => {
      cancelled = true
    }
  }, [content, needsMath])

  return (
    <div
      className={className}
      dangerouslySetInnerHTML={{ __html: math ?? plain }}
    />
  )
}
