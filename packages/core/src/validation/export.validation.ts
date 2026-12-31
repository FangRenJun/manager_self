import type {
  ExportValidationContext,
  ExportValidationResult,
  Product,
  ValidationIssue,
} from '../types'
import { makeIssue } from './issue'
import { validateProduct } from './product.validation'

const EXPORTABLE_STATUSES = new Set(['ready', 'exported'])

/** 纯函数：不修改入参；已删除商品直接 blocked，不进入 passed。 */
export function validateForExport(
  products: Product[],
  ctx: ExportValidationContext,
): ExportValidationResult {
  const passed: string[] = []
  const blocked: ExportValidationResult['blocked'] = []
  const warnings: ValidationIssue[] = []
  const issues: ValidationIssue[] = []

  for (const product of products) {
    if (product.deleted_at) {
      const issue = makeIssue('ENTITY_DELETED', '已删除商品不得导出', { field: 'deleted_at' })
      blocked.push({ product_id: product.product_id, sygnatura: product.sygnatura, issues: [issue] })
      issues.push(issue)
      continue
    }

    const productIssues = validateProduct(product, {
      stage: 'export',
      profileExists: ctx.profileExists,
      defsByCategory: ctx.defsByCategory,
    }).issues

    const statusIssues = EXPORTABLE_STATUSES.has(product.product_status)
      ? []
      : [makeIssue('STATUS_TRANSITION_INVALID', '仅 ready / exported 商品可导出', {
          field: 'product_status',
        })]

    // 上架设置不在 CSV 中：缺失只提示，不阻塞导出
    const listingIssues = product.listing_settings
      ? []
      : [
          makeIssue('REQUIRED_MISSING', '未配置上架设置（配送/付款/发货地），请在上架前人工核对后台', {
            field: 'listing_settings',
            severity: 'warning',
          }),
        ]

    const currentIssues = [...statusIssues, ...listingIssues, ...productIssues]
    const productWarnings = currentIssues.filter((issue) => issue.severity === 'warning')
    warnings.push(...productWarnings)
    issues.push(...currentIssues)

    if (currentIssues.some((issue) => issue.severity === 'error')) {
      blocked.push({
        product_id: product.product_id,
        sygnatura: product.sygnatura,
        issues: currentIssues,
      })
    } else {
      passed.push(product.product_id)
    }
  }

  return {
    ok: blocked.length === 0,
    passed,
    blocked,
    warnings_count: warnings.length,
    warnings,
    issues,
  }
}
