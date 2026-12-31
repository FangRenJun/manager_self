import type { DatabaseSync } from 'node:sqlite'

import { validateForExport } from '@allegro/core'
import type { Product, ProductStatus, ValidationIssue } from '@allegro/core'
import { FIXED_EXPORT_COLUMNS, buildExportRow, escapeCsvField } from '@allegro/core/csv'

import { buildExportValidationContext, loadDefsByCategory } from '../db/validation-context'
import { ServiceError } from './errors'
import { mapProductRow } from './types'

export const MAX_EXPORT_ROWS = 10_000
export const MAX_EXPORT_BYTES = 50 * 1024 * 1024

export interface ExportColumn {
  /** CSV 表头原文（固定列名或 `category_params.<param_id>`）。 */
  key: string
  label: string
  source: 'fixed' | 'category_param'
}

export interface ExportPreviewRow {
  product_id: string
  sygnatura: string
  name: string
  product_status: ProductStatus
  blocked: boolean
  values: Record<string, string>
}

export interface ExportBlockedItem {
  product_id: string
  sygnatura: string
  issues: ValidationIssue[]
}

export interface ExportPreviewResult {
  selected_count: number
  can_export: boolean
  columns: ExportColumn[]
  rows: ExportPreviewRow[]
  warnings_count: number
  warnings: ValidationIssue[]
  blocked: ExportBlockedItem[]
  issues: ValidationIssue[]
}

export interface ExportEvaluation {
  /** 选中商品（按入参顺序，含已删除商品）。 */
  products: Product[]
  /** 通过校验、允许写入 CSV 的商品。 */
  passed: Product[]
  columns: ExportColumn[]
  warnings_count: number
  warnings: ValidationIssue[]
  blocked: ExportBlockedItem[]
  issues: ValidationIssue[]
}

/** 与 core `makeIssue` 同形（core 未从根导出）。 */
function makeIssue(
  code: ValidationIssue['code'],
  message: string,
  options: { field?: string; severity?: ValidationIssue['severity'] } = {},
): ValidationIssue {
  const issue: ValidationIssue = { code, message, severity: options.severity ?? 'error' }
  if (options.field !== undefined) issue.field = options.field
  return issue
}

/** 导出只接受 `ready`：`draft` 未完成校验，`exported`/`archived` 不属于本次待导出批次。 */
const EXPORTABLE_STATUS: ProductStatus = 'ready'

function loadSelectedProducts(db: DatabaseSync, productIds: string[]): Product[] {
  const ids = [...new Set(productIds.map((id) => String(id).trim()).filter((id) => id.length > 0))]
  if (ids.length === 0) throw new ServiceError('INPUT_INVALID', '请先选择要导出的商品')

  const placeholders = ids.map(() => '?').join(', ')
  const rows = db
    .prepare(`SELECT * FROM products WHERE product_id IN (${placeholders})`)
    .all(...ids) as Array<Record<string, unknown>>
  const byId = new Map(rows.map((row) => [String(row.product_id), mapProductRow(row)]))
  const missing = ids.filter((id) => !byId.has(id))
  if (missing.length > 0) throw new ServiceError('ENTITY_NOT_FOUND', `商品不存在：${missing.join(', ')}`)

  return ids.map((id) => byId.get(id) as Product)
}

/** 固定 9 列 + 类目参数动态列（先按 `category_param_defs.sort_order`，再补商品里出现的未知参数键）。 */
function buildColumns(db: DatabaseSync, products: Product[]): ExportColumn[] {
  const defsByCategory = loadDefsByCategory(db)
  const columns: ExportColumn[] = FIXED_EXPORT_COLUMNS.map((key) => ({
    key,
    label: key,
    source: 'fixed',
  }))
  const seen = new Set<string>()

  for (const product of products) {
    for (const def of defsByCategory[product.category_id ?? ''] ?? []) {
      if (seen.has(def.param_id)) continue
      seen.add(def.param_id)
      columns.push({
        key: `category_params.${def.param_id}`,
        label: def.label_pl,
        source: 'category_param',
      })
    }
  }

  const extras = new Set<string>()
  for (const product of products) {
    for (const paramId of Object.keys(product.category_params ?? {})) {
      if (!seen.has(paramId)) extras.add(paramId)
    }
  }
  for (const paramId of [...extras].sort()) {
    columns.push({ key: `category_params.${paramId}`, label: paramId, source: 'category_param' })
  }
  return columns
}

function duplicateSygnaturaIssues(products: Product[]): Map<string, ValidationIssue> {
  const counts = new Map<string, number>()
  for (const product of products) {
    if (product.deleted_at) continue
    counts.set(product.sygnatura, (counts.get(product.sygnatura) ?? 0) + 1)
  }
  const issues = new Map<string, ValidationIssue>()
  for (const product of products) {
    if (product.deleted_at) continue
    if ((counts.get(product.sygnatura) ?? 0) > 1) {
      issues.set(
        product.product_id,
        makeIssue('SYGNATURA_DUPLICATE', `同一次导出内 EXTERNAL_ID 重复：${product.sygnatura}`, {
          field: 'sygnatura',
        }),
      )
    }
  }
  return issues
}

function mergeBlocked(
  blocked: ExportBlockedItem[],
  products: Product[],
  extra: Map<string, ValidationIssue>,
): ExportBlockedItem[] {
  const merged = new Map(blocked.map((item) => [item.product_id, { ...item, issues: [...item.issues] }]))
  for (const [productId, issue] of extra) {
    const product = products.find((item) => item.product_id === productId)
    if (!product) continue
    const current = merged.get(productId)
    if (current) current.issues.push(issue)
    else merged.set(productId, { product_id: productId, sygnatura: product.sygnatura, issues: [issue] })
  }
  return products
    .map((product) => merged.get(product.product_id))
    .filter((item): item is ExportBlockedItem => Boolean(item))
}

/** 跑 core `validateForExport`，再叠加“仅 ready 可导出”与导出内 `EXTERNAL_ID` 重复两条链路规则。 */
export function evaluateExport(db: DatabaseSync, productIds: string[]): ExportEvaluation {
  const products = loadSelectedProducts(db, productIds)
  const result = validateForExport(products, buildExportValidationContext(db))

  const statusBlocked: ExportBlockedItem[] = products
    .filter((product) => !product.deleted_at && product.product_status !== EXPORTABLE_STATUS)
    .map((product) => ({
      product_id: product.product_id,
      sygnatura: product.sygnatura,
      issues: [
        makeIssue('STATUS_TRANSITION_INVALID', '仅 ready 商品可导出', {
          field: 'product_status',
        }),
      ],
    }))

  const passedIds = new Set(
    result.passed.filter((productId) => !statusBlocked.some((item) => item.product_id === productId)),
  )
  const passed = products.filter((product) => passedIds.has(product.product_id))

  const duplicates = duplicateSygnaturaIssues(products)
  const blocked = mergeBlocked([...result.blocked, ...statusBlocked], products, duplicates)
  const blockedIds = new Set(blocked.map((item) => item.product_id))
  const issues = [
    ...result.issues,
    ...statusBlocked.flatMap((item) => item.issues),
    ...duplicates.values(),
  ]

  return {
    products,
    passed: passed.filter((product) => !blockedIds.has(product.product_id)),
    columns: buildColumns(db, products.filter((product) => !product.deleted_at)),
    warnings_count: result.warnings_count,
    warnings: result.warnings,
    blocked,
    issues,
  }
}

/** 预览页数据：全部选中商品都出行，blocked 行带原因；CSV 只写 passed。 */
export function previewExport(db: DatabaseSync, productIds: string[]): ExportPreviewResult {
  const evaluation = evaluateExport(db, productIds)
  const blockedIds = new Set(evaluation.blocked.map((item) => item.product_id))
  const columnKeys = evaluation.columns.map((column) => column.key)

  const rows: ExportPreviewRow[] = evaluation.products.map((product) => {
    const cells = buildExportRow(product, columnKeys)
    const values: Record<string, string> = {}
    columnKeys.forEach((key, index) => {
      values[key] = cells[index] ?? ''
    })
    return {
      product_id: product.product_id,
      sygnatura: product.sygnatura,
      name: product.name,
      product_status: product.product_status,
      blocked: blockedIds.has(product.product_id),
      values,
    }
  })

  return {
    selected_count: evaluation.products.length,
    can_export: evaluation.blocked.length === 0 && evaluation.passed.length > 0,
    columns: evaluation.columns,
    rows,
    warnings_count: evaluation.warnings_count,
    warnings: evaluation.warnings,
    blocked: evaluation.blocked,
    issues: evaluation.issues,
  }
}

/** UTF-8 BOM + CRLF，`,` 分隔；单元格按 §15.1 双引号规则转义。 */
export function serializeExportCsv(evaluation: ExportEvaluation): string {
  const columnKeys = evaluation.columns.map((column) => column.key)
  const lines = [columnKeys.map((key) => escapeCsvField(key)).join(',')]
  for (const product of evaluation.passed) {
    lines.push(buildExportRow(product, columnKeys).map((cell) => escapeCsvField(cell)).join(','))
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** >10,000 行或文本超过 50MB 直接拒绝，不生成文件。 */
export function assertExportSize(evaluation: ExportEvaluation, csv: string): void {
  if (evaluation.passed.length > MAX_EXPORT_ROWS) {
    throw new ServiceError(
      'INPUT_INVALID',
      `导出超过 ${MAX_EXPORT_ROWS.toLocaleString('en-US')} 行，请分批导出`,
    )
  }
  if (Buffer.byteLength(csv, 'utf8') > MAX_EXPORT_BYTES) {
    throw new ServiceError('INPUT_INVALID', '导出文件超过 50MB，请分批导出')
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** `allegro_export_YYYYMMDD_HHmm.csv`（本地时间）。 */
export function exportFileName(date: Date = new Date()): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}`
  return `allegro_export_${day}_${time}.csv`
}
