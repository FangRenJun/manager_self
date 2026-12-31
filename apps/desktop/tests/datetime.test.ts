import { describe, expect, it } from 'vitest'

import { formatDateTime } from '../src/util/datetime'

describe('formatDateTime（T232）', () => {
  it('ISO 字符串按本地时间渲染为 YYYY-MM-DD HH:mm:ss', () => {
    const local = new Date(2026, 4, 6, 7, 8, 9)
    expect(formatDateTime(local.toISOString())).toBe('2026-05-06 07:08:09')
  })

  it('空值显示破折号，非法值原样返回', () => {
    expect(formatDateTime(null)).toBe('—')
    expect(formatDateTime(undefined)).toBe('—')
    expect(formatDateTime('')).toBe('—')
    expect(formatDateTime('not-a-date')).toBe('not-a-date')
  })
})
