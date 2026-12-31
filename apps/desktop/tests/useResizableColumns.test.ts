import { describe, expect, it } from 'vitest'

import { useResizableColumns } from '../src/composables/useResizableColumns'
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from '../src/util/column-widths'

interface MemoryStorage {
  data: Map<string, string>
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function createMemoryStorage(initial?: Record<string, string>): MemoryStorage {
  const data = new Map<string, string>(Object.entries(initial ?? {}))
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

describe('useResizableColumns', () => {
  // T227
  it('初始列宽为默认值与已存列宽的合并，已存值优先（T227）', () => {
    const storage = createMemoryStorage({
      'ui.sync-peers.columnWidths': JSON.stringify({ peer_name: 260 }),
    })
    const table = useResizableColumns('sync-peers', { peer_name: 180, actions: 110 }, storage)
    expect(table.widths.value).toEqual({ peer_name: 260, actions: 110 })
  })

  // T228
  it('size 返回可拖拽配置，未知键回退 120（T228）', () => {
    const storage = createMemoryStorage()
    const table = useResizableColumns('templates', { name: 240 }, storage)
    expect(table.size('name')).toEqual({
      width: 240,
      resizable: true,
      minWidth: MIN_COLUMN_WIDTH,
      maxWidth: MAX_COLUMN_WIDTH,
    })
    expect(table.size('dynamic_column').width).toBe(120)
  })

  // T229
  it('拖拽后更新状态并落盘，非法宽度忽略（T229）', () => {
    const storage = createMemoryStorage()
    const table = useResizableColumns('backup-tables', { name: 220, rows: 120 }, storage)
    expect(table.scrollX.value).toBe(340)

    table.onColumnResize(300, 300, { key: 'name' })
    expect(table.widths.value.name).toBe(300)
    expect(table.scrollX.value).toBe(420)
    expect(JSON.parse(storage.getItem('ui.backup-tables.columnWidths') as string)).toEqual({ name: 300, rows: 120 })

    table.onColumnResize(50, 50, { key: 'rows' })
    expect(table.widths.value.rows).toBe(120)

    table.onColumnResize(200, 200, {})
    expect(table.widths.value).toEqual({ name: 300, rows: 120 })
  })
})
