/** 去掉 HTML 标签并压缩空白，用于列表摘要。 */
export function stripHtml(html: string | null | undefined): string {
  if (!html) return ''
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

export function htmlExcerpt(html: string | null | undefined, maxLength = 120): string {
  const text = stripHtml(html)
  return text.length <= maxLength ? text : `${text.slice(0, maxLength)}…`
}
