/**
 * Escape text destined for `dangerouslySetInnerHTML`.
 *
 * Lives on its own so the plain-text render path doesn't have to pull in the
 * katex chunk to reach it.
 */
export const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
