import {
  FIXED_EXPORT_COLUMNS,
  buildExportErrorReportCsv,
  buildExportRow,
  escapeCsvField,
  validateForExport,
} from '@allegro/core/web'
import type {
  CategoryParamDef,
  ExportValidationContext,
  Product,
  ProductStatus,
  ValidationIssue,
} from '@allegro/core/web'

import { mapProductRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'
import type { CsvFilePort } from './csvFilePort'

/** CSV 操作错误：与模板/档案仓储同构，带 `code`。 */
export class CsvOpError extends Error {
  readonly code: string
  readonly issues: ValidationIssue[]

  constructor(code: string, message: string, issues: ValidationIssue[] = []) {
    super(message)
    this.name = 'CsvOpError'
    this.code = code
    this.issues = issues
  }
}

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

export interface ExportEvaluation {
  products: Product[]
  passed: Product[]
  columns: ExportColumn[]
  warnings_count: number
  warnings: ValidationIssue[]
  blocked: ExportBlockedItem[]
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

/** 与 core `makeIssue` 同形（core 未从子入口导出该工厂）。 */
function makeIssue(
  code: ValidationIssue['code'],
  message: string,
  options: { field?: string; severity?: ValidationIssue['severity'] } = {},
): ValidationIssue {
  const issue: ValidationIssue = { code, message, severity: options.severity ?? 'error' }
  if (options.field !== undefined) issue.field = options.field
  return issue
}

/** 导出只接受 `ready`（桌面 `csvExportService` 同口径）。 */
const EXPORTABLE_STATUS: ProductStatus = 'ready'

/** `category_param_defs` 按类目分组（异步预取版，模板仓储同套路）。 */
export async function loadDefsByCategory(db: MobileDb): Promise<Record<string, CategoryParamDef[]>> {
  const rows = await db.query('SELECT * FROM category_param_defs ORDER BY category_id, sort_order')
  const byCategory: Record<string, CategoryParamDef[]> = {}
  for (const row of rows) {
    const categoryId = String(row.category_id)
    let allowedValues: string[] | null = null
    if (row.allowed_values !== null && row.allowed_values !== undefined) {
      try {
        allowedValues = JSON.parse(String(row.allowed_values)) as string[]
      } catch {
        allowedValues = null
      }
    }
    const def: CategoryParamDef = {
      param_id: String(row.param_id),
      category_id: categoryId,
      label_pl: String(row.label_pl),
      label_zh: (row.label_zh as string | null) ?? null,
      value_type: row.value_type as CategoryParamDef['value_type'],
      required: Number(row.required) === 1,
      allowed_values: allowedValues,
      sort_order: Number(row.sort_order),
    }
    ;(byCategory[categoryId] ??= []).push(def)
  }
  return byCategory
}

async function buildExportContext(db: MobileDb): Promise<ExportValidationContext> {
  const [profileRows, defsByCategory] = await Promise.all([
    db.query(
      'SELECT profile_id FROM manufacturer_profiles UNION SELECT profile_id FROM responsible_person_profiles',
    ),
    loadDefsByCategory(db),
  ])
  const profiles = new Set(profileRows.map((row) => String(row.profile_id)))
  return { profileExists: (id) => profiles.has(id), defsByCategory }
}

async function loadSelectedProducts(db: MobileDb, productIds: string[]): Promise<Product[]> {
  const ids = [...new Set(productIds.map((id) => String(id).trim()).filter((id) => id.length > 0))]
  if (ids.length === 0) throw new CsvOpError('INPUT_INVALID', '请先选择要导出的商品')

  const placeholders = ids.map(() => '?').join(', ')
  const rows = await db.query(`SELECT * FROM products WHERE product_id IN (${placeholders})`, ids)
  const byId = new Map(rows.map((row) => [String(row.product_id), mapProductRow(row)]))
  const missing = ids.filter((id) => !byId.has(id))
  if (missing.length > 0) throw new CsvOpError('ENTITY_NOT_FOUND', `商品不存在：${missing.join(', ')}`)

  return ids.map((id) => byId.get(id) as Product)
}

/** 固定 9 列 + 类目参数动态列（先按 def 顺序，再补商品里出现的未知参数键）。 */
function buildColumns(products: Product[], defsByCategory: Record<string, CategoryParamDef[]>): ExportColumn[] {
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

/** core `validateForExport` + 「仅 ready 可导出」+ 导出内 `EXTERNAL_ID` 重复两条链路规则。 */
export async function evaluateExport(db: MobileDb, productIds: string[]): Promise<ExportEvaluation> {
  const products = await loadSelectedProducts(db, productIds)
  const ctx = await buildExportContext(db)
  const result = validateForExport(products, ctx)

  const statusBlocked: ExportBlockedItem[] = products
    .filter((product) => !product.deleted_at && product.product_status !== EXPORTABLE_STATUS)
    .map((product) => ({
      product_id: product.product_id,
      sygnatura: product.sygnatura,
      issues: [makeIssue('STATUS_TRANSITION_INVALID', '仅 ready 商品可导出', { field: 'product_status' })],
    }))

  const blockedByStatus = new Set(statusBlocked.map((item) => item.product_id))
  const passedIds = new Set(result.passed.filter((id) => !blockedByStatus.has(id)))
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
    columns: buildColumns(
      products.filter((product) => !product.deleted_at),
      await loadDefsByCategory(db),
    ),
    warnings_count: result.warnings_count,
    warnings: result.warnings,
    blocked,
    issues,
  }
}

/** 预览页数据：全部选中商品都出行，blocked 行带原因；CSV 只写 passed。 */
export async function previewExport(db: MobileDb, productIds: string[]): Promise<ExportPreviewResult> {
  const evaluation = await evaluateExport(db, productIds)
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

/** UTF-8 BOM + CRLF，`,` 分隔；单元格按双引号规则转义。 */
export function serializeExportCsv(evaluation: ExportEvaluation): string {
  const columnKeys = evaluation.columns.map((column) => column.key)
  const lines = [columnKeys.map((key) => escapeCsvField(key)).join(',')]
  for (const product of evaluation.passed) {
    lines.push(buildExportRow(product, columnKeys).map((cell) => escapeCsvField(cell)).join(','))
  }
  return `﻿${lines.join('\r\n')}\r\n`
}

/** >10,000 行或文本超过 50MB 直接拒绝，不生成文件。 */
export function assertExportSize(evaluation: ExportEvaluation, csv: string): void {
  if (evaluation.passed.length > MAX_EXPORT_ROWS) {
    throw new CsvOpError('INPUT_INVALID', `导出超过 ${MAX_EXPORT_ROWS.toLocaleString('en-US')} 行，请分批导出`)
  }
  const bytes = new TextEncoder().encode(csv).byteLength
  if (bytes > MAX_EXPORT_BYTES) {
    throw new CsvOpError('INPUT_INVALID', '导出文件超过 50MB，请分批导出')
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

/** 阻断明细 → 错误报告 CSV（复用 core `buildExportErrorReportCsv`）。 */
export function buildBlockedReport(evaluation: ExportEvaluation): string {
  return buildExportErrorReportCsv(
    evaluation.blocked.map((item) => ({
      product_id: item.product_id,
      sygnatura: item.sygnatura,
      issues: item.issues,
    })),
  )
}

export interface ExportRunResult {
  fileName: string
  uri: string
  exportedCount: number
}

/** 预览 → 序列化 → 尺寸守卫 → 写文件并交系统分享。 */
export async function runExport(
  db: MobileDb,
  productIds: string[],
  port: CsvFilePort,
): Promise<ExportRunResult> {
  const evaluation = await evaluateExport(db, productIds)
  const csv = serializeExportCsv(evaluation)
  assertExportSize(evaluation, csv)
  const fileName = exportFileName()
  const uri = await port.writeCsv(fileName, new TextEncoder().encode(csv))
  return { fileName, uri, exportedCount: evaluation.passed.length }
}
