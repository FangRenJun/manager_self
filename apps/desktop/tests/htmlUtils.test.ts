import { describe, expect, it } from 'vitest'

import { htmlExcerpt, stripHtml } from '@allegro/core/labels'

describe('stripHtml / htmlExcerpt', () => {
  it('去掉标签与常见实体并压缩空白', () => {
    expect(stripHtml('<p>Zabawka&nbsp;antystresowa</p><p>Druga linia</p>')).toBe('Zabawka antystresowa Druga linia')
    expect(stripHtml('A &amp; B &lt;test&gt;')).toBe('A & B <test>')
    expect(stripHtml(null)).toBe('')
  })

  it('摘要按长度截断并追加省略号', () => {
    expect(htmlExcerpt('<p>abcdef</p>', 3)).toBe('abc…')
    expect(htmlExcerpt('<p>abc</p>', 10)).toBe('abc')
  })
})
