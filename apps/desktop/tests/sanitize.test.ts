// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { sanitizeHtml } from '../src/util/sanitize'

describe('sanitizeHtml', () => {
  it('保留允许的排版标签', () => {
    expect(sanitizeHtml('<p><strong>Opis</strong></p>')).toContain('<strong>Opis</strong>')
  })

  it('移除 script 与事件属性', () => {
    const dirty = '<p onclick="alert(1)">ok</p><script>alert(2)</script><img src=x onerror="alert(3)">'
    const clean = sanitizeHtml(dirty)
    expect(clean).not.toContain('script')
    expect(clean).not.toContain('onclick')
    expect(clean).not.toContain('onerror')
  })
})
