import { computed, ref } from 'vue'

import {
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  loadTableColumnWidths,
  sanitizeWidth,
  saveTableColumnWidths,
} from '../util/column-widths'
import type { StorageLike } from '../util/column-widths'

export interface ResizableColumnSize {
  width: number
  resizable: true
  minWidth: number
  maxWidth: number
}

/**
 * 通用列宽拖拽能力（口径同商品库表格）：
 * - `size(key)` 展开到列定义上，naive-ui 才会渲染拖拽手柄；
 * - `onColumnResize` 挂到 `@unstable-column-resize`，按 tableId 分键持久化；
 * - `scrollX` 为各列宽之和，配到 `:scroll-x` 保证横向滚动与拖拽一致。
 */
export function useResizableColumns(
  tableId: string,
  defaults: Record<string, number>,
  storage?: StorageLike | null,
) {
  const widths = ref<Record<string, number>>({ ...defaults, ...loadTableColumnWidths(tableId, storage) })

  const scrollX = computed(() => Object.values(widths.value).reduce((sum, width) => sum + width, 0))

  function size(key: string): ResizableColumnSize {
    return {
      width: widths.value[key] ?? defaults[key] ?? 120,
      resizable: true,
      minWidth: MIN_COLUMN_WIDTH,
      maxWidth: MAX_COLUMN_WIDTH,
    }
  }

  /** 第二个参数是 naive-ui 按列 minWidth/maxWidth 收敛后的实际宽度，落盘用它才不会与渲染不一致。 */
  function onColumnResize(_resizedWidth: number, limitedWidth: number, column: { key?: string | number }): void {
    const key = column?.key
    const width = sanitizeWidth(limitedWidth)
    if (key === undefined || key === null || width === null) return
    widths.value = { ...widths.value, [String(key)]: width }
    saveTableColumnWidths(tableId, widths.value, storage)
  }

  return { widths, size, scrollX, onColumnResize }
}