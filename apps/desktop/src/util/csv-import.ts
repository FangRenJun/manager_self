import { CSV_IGNORE_TARGET } from '@allegro/core/csv'

import type { ImportMappingRecord } from '../api'

export interface ImportTargetOption {
  label: string
  value: string
}

/** 映射下拉：商品字段 + 显式忽略；`category_params.*` 由用户直接输入（下拉支持 tag）。 */
export const IMPORT_TARGET_OPTIONS: ImportTargetOption[] = [
  { label: '忽略该列（__ignore__）', value: CSV_IGNORE_TARGET },
  { label: '内部标识 sygnatura', value: 'sygnatura' },
  { label: '标题 name', value: 'name' },
  { label: 'GTIN', value: 'gtin' },
  { label: '品牌 brand', value: 'brand' },
  { label: '制造商代码 manufacturer_code', value: 'manufacturer_code' },
  { label: '价格 price', value: 'price' },
  { label: '库存 stock', value: 'stock' },
  { label: '描述 description', value: 'description' },
  { label: '描述语言 description_language', value: 'description_language' },
  { label: '类目路径 category_path', value: 'category_path' },
  { label: '类目 ID category_id', value: 'category_id' },
  { label: '商品模式 offer_product_mode', value: 'offer_product_mode' },
  { label: '成色 condition', value: 'condition' },
  { label: '包装成色 package_condition', value: 'package_condition' },
]

/** 导入必填映射列：`CATEGORY` 非必填（空值按空值入库，仅 warning）。 */
export const IMPORT_REQUIRED_TARGETS = [
  'sygnatura',
  'name',
  'price',
  'gtin',
  'stock',
  'brand',
] as const

const KNOWN_HEADERS: Record<string, string> = {
  GTIN: 'gtin',
  EXTERNAL_ID: 'sygnatura',
  NAME: 'name',
  STOCK: 'stock',
  PRICE: 'price',
  MPN: 'manufacturer_code',
  DESCRIPTION: 'description',
  CATEGORY: 'category_path',
  BRAND: 'brand',
}

const IGNORED_HEADERS = new Set(['AI_COCREATED', 'LISTING_SETTINGS', 'OFFER_PRODUCT_MODE', 'CONDITION'])

/** 表头猜测：官方固定列按名称命中，图片/上架设置列忽略，其余视为类目参数列。 */
export function guessFieldMap(headers: string[]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const header of headers) {
    const key = header.trim()
    if (key.length === 0) {
      map[header] = CSV_IGNORE_TARGET
      continue
    }
    const upper = key.toUpperCase()
    if (/^IMAGE\d+$/.test(upper) || IGNORED_HEADERS.has(upper)) {
      map[header] = CSV_IGNORE_TARGET
      continue
    }
    map[header] = KNOWN_HEADERS[upper] ?? `category_params.${key}`
  }
  return map
}

/** 缺失的必填目标（用于第二步阻止继续）。 */
export function missingRequiredTargets(fieldMap: Record<string, string>): string[] {
  const targets = new Set(Object.values(fieldMap))
  return IMPORT_REQUIRED_TARGETS.filter((target) => !targets.has(target))
}

/** Pinia 的 fieldMap 是响应式 Proxy，进 IPC 前必须重建纯对象。 */
export function toPlainFieldMap(fieldMap: Record<string, string>): Record<string, string> {
  const plain: Record<string, string> = {}
  for (const [header, target] of Object.entries(fieldMap)) {
    const key = String(header)
    const value = typeof target === 'string' ? target.trim() : ''
    if (key.trim().length === 0 || value.length === 0) continue
    plain[key] = value
  }
  return plain
}

/** 表头签名完全一致时自动套用历史映射。 */
export function mappingMatchesSignature(
  mapping: ImportMappingRecord,
  headerSignature: string[],
): boolean {
  if (mapping.header_signature.length !== headerSignature.length) return false
  return mapping.header_signature.every((header, index) => header === headerSignature[index])
}
