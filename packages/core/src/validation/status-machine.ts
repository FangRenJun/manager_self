import type { ProductStatus } from '../enums'
import type { Product, ValidationResult } from '../types'
import { makeIssue, toResult } from './issue'

const TRANSITIONS: Record<ProductStatus, readonly ProductStatus[]> = {
  draft: ['ready'],
  ready: ['exported'],
  exported: ['ready', 'archived'],
  archived: [],
}

export function canTransition(from: ProductStatus, to: ProductStatus): boolean {
  return TRANSITIONS[from].includes(to)
}

export function assertTransition(
  from: ProductStatus,
  to: ProductStatus,
  product: Product,
): ValidationResult {
  const issues = []
  if (!canTransition(from, to)) {
    issues.push(
      makeIssue('STATUS_TRANSITION_INVALID', `不允许的状态迁移：${from} → ${to}`, {
        field: 'product_status',
      }),
    )
  }
  if (to === 'ready' && !product.safety_info_confirmed) {
    issues.push(
      makeIssue('SAFETY_NOT_CONFIRMED', '进入 ready 前必须完成安全信息人工确认', {
        field: 'safety_info_confirmed',
      }),
    )
  }
  return toResult(issues)
}
