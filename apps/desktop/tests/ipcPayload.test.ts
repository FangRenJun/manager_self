import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'

import { toPlainListFilter } from '../src/util/ipc-payload'

describe('toPlainListFilter', () => {
  it('响应式 Proxy 无法直接 structuredClone（复现根因）', () => {
    const proxy = reactive({ query: 'abc', status: null, categoryId: null })
    expect(() => structuredClone(proxy)).toThrow()
  })

  it('转换后的纯对象可被 structuredClone', () => {
    const payload = toPlainListFilter(reactive({ query: 'abc', status: null, categoryId: null }))
    expect(() => structuredClone(payload)).not.toThrow()
    expect(payload).toEqual({
      query: 'abc',
      status: null,
      categoryId: null,
      includeDeleted: false,
      page: undefined,
      pageSize: undefined,
    })
  })

  it('缺省字段归一化为 IPC 可序列化值', () => {
    const payload = toPlainListFilter({})
    expect(payload.query).toBe('')
    expect(payload.status).toBeNull()
    expect(payload.categoryId).toBeNull()
  })
})
