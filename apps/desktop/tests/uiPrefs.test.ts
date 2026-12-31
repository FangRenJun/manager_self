import { describe, expect, it } from 'vitest'

import {
  COLUMN_WIDTHS_STORAGE_KEY,
  DEFAULT_COLUMN_WIDTHS,
  columnWidthsStorageKey,
  loadColumnWidths,
  loadTableColumnWidths,
  sanitizeWidth,
  saveColumnWidths,
  saveTableColumnWidths,
} from '../src/util/column-widths'
import { fieldLabelParts } from '../src/util/labels'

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

describe('fieldLabelParts', () => {
  it('按全角冒号拆成波兰语与中文两段', () => {
    expect(fieldLabelParts('name')).toEqual({ pl: 'Tytuł', zh: '标题' })
    expect(fieldLabelParts('sygnatura')).toEqual({ pl: 'Sygnatura', zh: '卖家自定义货号' })
  })

  it('中文为空时第二段为空字符串', () => {
    expect(fieldLabelParts('description').zh).toBe('商品描述')
    const parts = fieldLabelParts('__unknown_field__')
    expect(parts.zh).toBe('')
    expect(parts.pl.length).toBeGreaterThan(0)
  })
})

describe('sanitizeWidth', () => {
  it('保留 80–800 之间的整数宽度', () => {
    expect(sanitizeWidth(180)).toBe(180)
    expect(sanitizeWidth(180.4)).toBe(180)
    expect(sanitizeWidth(80)).toBe(80)
    expect(sanitizeWidth(800)).toBe(800)
  })

  it('越界、非数字、非有限值一律返回 null', () => {
    expect(sanitizeWidth(79)).toBeNull()
    expect(sanitizeWidth(801)).toBeNull()
    expect(sanitizeWidth(Number.NaN)).toBeNull()
    expect(sanitizeWidth(Number.POSITIVE_INFINITY)).toBeNull()
    expect(sanitizeWidth('180')).toBeNull()
    expect(sanitizeWidth(null)).toBeNull()
  })
})

describe('列宽持久化', () => {
  it('键名为 ui.productTable.columnWidths', () => {
    expect(COLUMN_WIDTHS_STORAGE_KEY).toBe('ui.productTable.columnWidths')
  })

  it('写入后可原样读回', () => {
    const storage = createMemoryStorage()
    saveColumnWidths({ sygnatura: 200, name: 300 }, storage)
    const raw = storage.getItem(COLUMN_WIDTHS_STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw as string)).toEqual({ sygnatura: 200, name: 300 })
    expect(loadColumnWidths(storage)).toEqual({ sygnatura: 200, name: 300 })
  })

  it('读取时忽略越界与非数字的值', () => {
    const storage = createMemoryStorage({
      [COLUMN_WIDTHS_STORAGE_KEY]: JSON.stringify({ sygnatura: 200, name: 10, price: '110', stock: 90 }),
    })
    expect(loadColumnWidths(storage)).toEqual({ sygnatura: 200, stock: 90 })
  })

  it('非法 JSON 与空键回退为空对象', () => {
    expect(loadColumnWidths(createMemoryStorage({ [COLUMN_WIDTHS_STORAGE_KEY]: '{oops' }))).toEqual({})
    expect(loadColumnWidths(createMemoryStorage())).toEqual({})
  })

  it('写入时过滤非法宽度', () => {
    const storage = createMemoryStorage()
    saveColumnWidths({ sygnatura: 200, name: 5000 }, storage)
    expect(loadColumnWidths(storage)).toEqual({ sygnatura: 200 })
  })

  it('没有 localStorage 时安全降级', () => {
    expect(loadColumnWidths(null)).toEqual({})
    expect(() => saveColumnWidths({ sygnatura: 200 }, null)).not.toThrow()
  })

  it('setItem 抛错不向外传播', () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    expect(() => saveColumnWidths({ sygnatura: 200 }, storage)).not.toThrow()
  })

  it('默认列宽覆盖商品库全部列', () => {
    expect(Object.keys(DEFAULT_COLUMN_WIDTHS).sort()).toEqual(
      ['brand', 'description_excerpt', 'name', 'price', 'product_status', 'stock', 'sygnatura', 'updated_at'].sort(),
    )
    for (const width of Object.values(DEFAULT_COLUMN_WIDTHS)) {
      expect(sanitizeWidth(width)).toBe(width)
    }
  })
})

// T224：全站列宽拖拽接入后，按表分键持久化
describe('按表分键列宽（T224）', () => {
  it('products 沿用旧键，其余表用 ui.<tableId>.columnWidths', () => {
    expect(columnWidthsStorageKey('products')).toBe(COLUMN_WIDTHS_STORAGE_KEY)
    expect(columnWidthsStorageKey('sync-log-entries')).toBe('ui.sync-log-entries.columnWidths')
  })

  it('不同表的列宽互不干扰', () => {
    const storage = createMemoryStorage()
    saveTableColumnWidths('export-jobs', { created_at: 200 }, storage)
    saveTableColumnWidths('profiles', { name: 260 }, storage)
    expect(loadTableColumnWidths('export-jobs', storage)).toEqual({ created_at: 200 })
    expect(loadTableColumnWidths('profiles', storage)).toEqual({ name: 260 })
    expect(loadColumnWidths(storage)).toEqual({})
  })

  it('products 的按表接口与旧接口读写同一键', () => {
    const storage = createMemoryStorage()
    saveColumnWidths({ sygnatura: 210 }, storage)
    expect(loadTableColumnWidths('products', storage)).toEqual({ sygnatura: 210 })
  })
})
