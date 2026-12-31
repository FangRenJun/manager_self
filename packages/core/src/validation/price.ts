import type { ValidationIssue, ValidationResult } from '../types'

/** decimal(12,2) 的格罗希上限。 */
const PRICE_MINOR_MAX = 999_999_999_999
const EPSILON = 1e-9

function priceIssue(code: ValidationIssue['code'], message: string): ValidationIssue {
  return { code, field: 'price', message, severity: 'error' }
}

function result(issues: ValidationIssue[]): ValidationResult {
  return { ok: issues.length === 0, issues }
}

export function priceToMinor(price: number): number {
  return Math.round(price * 100)
}

export function priceFromMinor(minor: number | null): number | null {
  return minor === null ? null : minor / 100
}

/** 领域价格（PLN）校验：允许 null/undefined（draft），其余必须是 >0、≤2 位小数、在 decimal(12,2) 范围内。 */
export function validatePrice(price: unknown): ValidationResult {
  if (price === null || price === undefined) return result([])
  if (typeof price !== 'number' || !Number.isFinite(price)) {
    return result([priceIssue('PRICE_INVALID', '价格必须是数字')])
  }
  if (price <= 0) {
    return result([priceIssue('PRICE_INVALID', '价格必须大于 0')])
  }
  const minor = priceToMinor(price)
  if (Math.abs(price * 100 - minor) > EPSILON) {
    return result([priceIssue('PRICE_PRECISION_INVALID', '价格最多两位小数')])
  }
  if (minor > PRICE_MINOR_MAX) {
    return result([priceIssue('PRICE_INVALID', '价格超出 decimal(12,2) 范围')])
  }
  return result([])
}
