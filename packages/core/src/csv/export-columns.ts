import type { CategoryParamValue, Product } from '../types'

/** 官方模板固定列（图片列 `IMAGE*` / `AI_COCREATED` 与 `listing_settings` 不参与 CSV）。 */
export const FIXED_EXPORT_COLUMNS = [
  'GTIN',
  'EXTERNAL_ID',
  'NAME',
  'STOCK',
  'PRICE',
  'MPN',
  'DESCRIPTION',
  'CATEGORY',
  'BRAND',
] as const
export type FixedExportColumn = (typeof FIXED_EXPORT_COLUMNS)[number]

const MULTI_VALUE_SEPARATOR = '|'
const HTML_PATTERN = /<[a-z!/][^>]*>/i

/** 导出价格：固定两位小数、无货币符号；空值输出空串。 */
export function formatPriceForCsv(price: number | null | undefined): string {
  if (price === null || price === undefined) return ''
  return price.toFixed(2)
}

/** 多值导出：`|` 连接且不加空格。 */
export function formatMultiValue(values: string[]): string {
  return values.filter((item) => item.length > 0).join(MULTI_VALUE_SEPARATOR)
}

/** 多值导入：按 `|` 拆并 trim 两侧空格；`/` 不拆（如材质牌号 `Stal nierdzewna 18/10`）。 */
export function parseMultiValue(text: string): string[] {
  return text
    .split(MULTI_VALUE_SEPARATOR)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

/** 描述列：含 HTML 标签时留空（商品照常导出，不阻塞）；纯文本原样输出。 */
export function formatDescriptionForCsv(description: string | null | undefined): string {
  if (!description) return ''
  return HTML_PATTERN.test(description) ? '' : description
}

function formatCategoryParam(value: CategoryParamValue): string {
  if (value === null || value === undefined) return ''
  if (Array.isArray(value)) return formatMultiValue(value)
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return value
}

export type ExportProduct = Pick<
  Product,
  | 'gtin'
  | 'sygnatura'
  | 'name'
  | 'stock'
  | 'price'
  | 'manufacturer_code'
  | 'description'
  | 'category_path'
  | 'brand'
  | 'category_params'
>

/** 单个单元格取值；`category_params.<param_id>` 动态列同样支持。 */
export function formatExportCell(product: ExportProduct, column: string): string {
  if (column.startsWith('category_params.')) {
    const paramId = column.slice('category_params.'.length)
    return formatCategoryParam(product.category_params?.[paramId] ?? null)
  }
  switch (column) {
    case 'GTIN':
      return product.gtin ?? ''
    case 'EXTERNAL_ID':
      return product.sygnatura
    case 'NAME':
      return product.name
    case 'STOCK':
      return String(product.stock)
    case 'PRICE':
      return formatPriceForCsv(product.price)
    case 'MPN':
      return product.manufacturer_code ?? ''
    case 'DESCRIPTION':
      return formatDescriptionForCsv(product.description)
    case 'CATEGORY':
      return product.category_path ?? ''
    case 'BRAND':
      return product.brand
    default:
      return ''
  }
}

/** 组装一行导出值，列顺序与 `columns` 一致。 */
export function buildExportRow(product: ExportProduct, columns: readonly string[]): string[] {
  return columns.map((column) => formatExportCell(product, column))
}
