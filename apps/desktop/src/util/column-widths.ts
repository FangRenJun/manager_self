export const COLUMN_WIDTHS_STORAGE_KEY = 'ui.productTable.columnWidths'

/** 按表分键：商品库沿用旧键保持用户已存的列宽不丢，其余表用 `ui.<tableId>.columnWidths`。 */
export function columnWidthsStorageKey(tableId: string): string {
  return tableId === 'products' ? COLUMN_WIDTHS_STORAGE_KEY : `ui.${tableId}.columnWidths`
}

export const DEFAULT_COLUMN_WIDTHS: Record<string, number> = {
  sygnatura: 170,
  name: 240,
  description_excerpt: 260,
  brand: 140,
  product_status: 130,
  price: 110,
  stock: 90,
  updated_at: 190,
}

export const MIN_COLUMN_WIDTH = 80
export const MAX_COLUMN_WIDTH = 800

type StorageLikeInternal = Pick<Storage, 'getItem' | 'setItem'>
export type StorageLike = StorageLikeInternal

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage) return storage
  return typeof localStorage === 'undefined' ? null : localStorage
}

export function sanitizeWidth(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < MIN_COLUMN_WIDTH || value > MAX_COLUMN_WIDTH) return null
  return Math.round(value)
}

function loadWidthsByKey(key: string, storage?: StorageLike | null): Record<string, number> {
  const target = resolveStorage(storage)
  if (!target) return {}
  try {
    const raw = target.getItem(key)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const result: Record<string, number> = {}
    for (const [key, value] of Object.entries(parsed)) {
      const width = sanitizeWidth(value)
      if (width !== null) result[key] = width
    }
    return result
  } catch {
    return {}
  }
}

function saveWidthsByKey(key: string, widths: Record<string, number>, storage?: StorageLike | null): void {
  const target = resolveStorage(storage)
  if (!target) return
  const sanitized: Record<string, number> = {}
  for (const [key, value] of Object.entries(widths)) {
    const width = sanitizeWidth(value)
    if (width !== null) sanitized[key] = width
  }
  try {
    target.setItem(key, JSON.stringify(sanitized))
  } catch {
    // localStorage 写入失败（配额/隐私模式）不影响使用
  }
}

/** 读取持久化列宽（商品库旧入口，行为不变）。 */
export function loadColumnWidths(storage?: StorageLike | null): Record<string, number> {
  return loadWidthsByKey(COLUMN_WIDTHS_STORAGE_KEY, storage)
}

export function saveColumnWidths(widths: Record<string, number>, storage?: StorageLike | null): void {
  saveWidthsByKey(COLUMN_WIDTHS_STORAGE_KEY, widths, storage)
}

/** 按表 ID 读取/写入列宽；多表接入时每张表独立持久化。 */
export function loadTableColumnWidths(tableId: string, storage?: StorageLike | null): Record<string, number> {
  return loadWidthsByKey(columnWidthsStorageKey(tableId), storage)
}

export function saveTableColumnWidths(
  tableId: string,
  widths: Record<string, number>,
  storage?: StorageLike | null,
): void {
  saveWidthsByKey(columnWidthsStorageKey(tableId), widths, storage)
}
