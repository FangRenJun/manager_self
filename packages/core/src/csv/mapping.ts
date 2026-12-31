import type { ValidationIssue, ValidationResult } from '../types'
import { toResult } from '../validation/issue'

/** 显式忽略某列。 */
export const CSV_IGNORE_TARGET = '__ignore__'

/** CSV 可写入的商品字段（系统字段与非导出字段不在内）。 */
export const CSV_IMPORTABLE_FIELDS = [
  'sygnatura',
  'name',
  'gtin',
  'brand',
  'manufacturer_code',
  'price',
  'stock',
  'description',
  'description_language',
  'category_id',
  'category_path',
  'offer_product_mode',
  'condition',
  'package_condition',
] as const

const IMPORTABLE = new Set<string>(CSV_IMPORTABLE_FIELDS)
const CATEGORY_PARAM_PREFIX = 'category_params.'

export type FieldTarget =
  | { kind: 'product'; field: string }
  | { kind: 'category_param'; paramId: string }
  | { kind: 'ignore' }
  | { kind: 'invalid' }

/** 把 `field_map` 的值解析成目标；`category_params.<param_id>` 的 param_id 不得为空。 */
export function resolveFieldTarget(target: string): FieldTarget {
  const value = target.trim()
  if (value === CSV_IGNORE_TARGET) return { kind: 'ignore' }
  if (value.startsWith(CATEGORY_PARAM_PREFIX)) {
    const paramId = value.slice(CATEGORY_PARAM_PREFIX.length).trim()
    return paramId.length > 0 ? { kind: 'category_param', paramId } : { kind: 'invalid' }
  }
  return IMPORTABLE.has(value) ? { kind: 'product', field: value } : { kind: 'invalid' }
}

/**
 * 校验字段映射：键 = CSV 列名原文，值 = 内部字段 / `category_params.<param_id>` / `__ignore__`。
 * 未知目标报 `CSV_MAPPING_INVALID`，并列出全部非法键。
 */
export function validateFieldMap(fieldMap: Record<string, string>): ValidationResult {
  const issues: ValidationIssue[] = []
  const invalidKeys: string[] = []

  for (const [csvColumn, target] of Object.entries(fieldMap)) {
    if (csvColumn.trim().length === 0) {
      issues.push({
        code: 'CSV_MAPPING_INVALID',
        message: 'CSV 列名不能为空',
        severity: 'error',
      })
      continue
    }
    if (typeof target !== 'string' || resolveFieldTarget(target).kind === 'invalid') {
      invalidKeys.push(csvColumn)
    }
  }

  if (invalidKeys.length > 0) {
    issues.push({
      code: 'CSV_MAPPING_INVALID',
      message: `字段映射目标非法：${invalidKeys.join(', ')}`,
      severity: 'error',
      context: { invalid_keys: invalidKeys },
    })
  }

  return toResult(issues)
}
