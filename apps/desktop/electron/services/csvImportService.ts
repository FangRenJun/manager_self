import { readFileSync } from 'node:fs'

import type { DatabaseSync } from 'node:sqlite'

import {
  applyCreateDefaults,
  validateProductCreateInput,
  validateTemplateApply,
} from '@allegro/core'
import type { Product, ProductCreateInput, ProductTemplate, ValidationIssue } from '@allegro/core'
import { decodeCsvBytes, parseCsv, parseMultiValue, resolveFieldTarget, validateFieldMap } from '@allegro/core/csv'
import type { CsvDelimiter, CsvEncoding } from '@allegro/core/csv'

import { ServiceError } from './errors'
import type { ImportRowIssue } from '@allegro/core/csv'
import { createProduct } from './productWriteService'
import { getTemplate } from './templateService'

export interface CsvInspectResult {
  file_path: string
  encoding: CsvEncoding
  delimiter: CsvDelimiter
  headers: string[]
  header_signature: string[]
  sample_rows: string[][]
  total_rows: number
}

export interface ImportPreviewRow {
  row: number
  sygnatura: string
  name: string
  status: 'ok' | 'error' | 'duplicate' | 'conflict'
  issues: ValidationIssue[]
}

export interface ImportPreviewResult {
  total: number
  preview_rows: ImportPreviewRow[]
  error_count: number
  duplicate_count: number
  conflict_count: number
}

export interface ImportCommitResult {
  created: number
  failed: number
  errors: ImportRowIssue[]
}

export interface CsvSourceInput {
  filePath: string
  delimiter?: CsvDelimiter
  fieldMap: Record<string, string>
  applyTemplateId?: string | null
}

/** 与 core `makeIssue` 同形（core 未从根导出）。 */
function makeIssue(
  code: ValidationIssue['code'],
  message: string,
  options: { field?: string; severity?: ValidationIssue['severity']; context?: Record<string, unknown> } = {},
): ValidationIssue {
  const issue: ValidationIssue = { code, message, severity: options.severity ?? 'error' }
  if (options.field !== undefined) issue.field = options.field
  if (options.context !== undefined) issue.context = options.context
  return issue
}

/** 导入必填映射列：`CATEGORY` 不在此列，空值落 `NULL` 并给 warning。 */
const REQUIRED_TARGETS = ['sygnatura', 'name', 'price', 'gtin', 'stock', 'brand'] as const

/** 模板补空允许写入的字段（`price`/`gtin`/`sygnatura`/`safety_info` 永不写入）。 */
const TEMPLATE_APPLY_FIELDS = new Set([
  'name',
  'brand',
  'condition',
  'manufacturer_code',
  'package_condition',
  'stock',
  'description',
  'description_language',
  'listing_settings',
  'manufacturer_profile_id',
  'responsible_person_profile_id',
])

const MAX_CSV_BYTES = 50 * 1024 * 1024
const MAX_CSV_ROWS = 10_000

function readParsed(input: { filePath: string; delimiter?: CsvDelimiter }) {
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(readFileSync(input.filePath))
  } catch {
    throw new ServiceError('INPUT_INVALID', `无法读取 CSV 文件：${input.filePath}`)
  }
  if (bytes.byteLength > MAX_CSV_BYTES) {
    throw new ServiceError('INPUT_INVALID', 'CSV 文件超过 50MB，请拆分后再导入')
  }
  let decoded: ReturnType<typeof decodeCsvBytes>
  try {
    decoded = decodeCsvBytes(bytes)
  } catch {
    throw new ServiceError(
      'CSV_ENCODING_UNSUPPORTED',
      'CSV 编码不受支持（仅支持 UTF-8 / UTF-8 BOM），请另存为 UTF-8 后重试',
    )
  }
  const parsed = parseCsv(decoded.text, input.delimiter ? { delimiter: input.delimiter } : {})
  const named = parsed.headers.filter((header) => header.trim().length > 0)
  if (new Set(named).size !== named.length) {
    throw new ServiceError('INPUT_INVALID', 'CSV 表头存在重复列名，请先修正表头')
  }
  if (parsed.rows.length > MAX_CSV_ROWS) {
    throw new ServiceError('INPUT_INVALID', 'CSV 超过 10,000 行，请拆分后再导入')
  }
  return { ...parsed, encoding: decoded.encoding }
}

export function inspectCsv(input: { filePath: string; delimiter?: CsvDelimiter }): CsvInspectResult {
  const parsed = readParsed(input)
  return {
    file_path: input.filePath,
    encoding: parsed.encoding,
    delimiter: parsed.delimiter,
    headers: parsed.headers,
    header_signature: parsed.headers,
    sample_rows: parsed.rows.slice(0, 5),
    total_rows: parsed.rows.length,
  }
}

function requireTargets(fieldMap: Record<string, string>): void {
  const targets = new Set(Object.values(fieldMap))
  const missing = REQUIRED_TARGETS.filter((target) => !targets.has(target))
  if (missing.length > 0) {
    throw new ServiceError('CSV_MAPPING_INVALID', `缺少必填列映射：${missing.join(', ')}`, [
      makeIssue('CSV_MAPPING_INVALID', `缺少必填列映射：${missing.join(', ')}`, {
        field: 'field_map',
        context: { missing_targets: missing },
      }),
    ])
  }
}

function validateMapping(fieldMap: Record<string, string>): void {
  const validated = validateFieldMap(fieldMap)
  if (!validated.ok) {
    throw new ServiceError('CSV_MAPPING_INVALID', '字段映射目标非法', validated.issues)
  }
  requireTargets(fieldMap)
}

function parsePriceIssue(raw: string): number | { issue: ValidationIssue } {
  const text = raw.trim()
  if (text.length === 0) return { issue: makeIssue('PRICE_INVALID', '价格为必填列，不能为空', { field: 'price' }) }
  const value = Number(text.replace(',', '.'))
  if (!Number.isFinite(value) || value <= 0) {
    return { issue: makeIssue('PRICE_INVALID', `价格非法：${raw}`, { field: 'price' }) }
  }
  return value
}

function parseStockIssue(raw: string): number | { issue: ValidationIssue } {
  const text = raw.trim()
  if (text.length === 0) return 0
  const value = Number(text)
  if (!Number.isInteger(value) || value < 0) {
    return { issue: makeIssue('INPUT_INVALID', `库存非法：${raw}`, { field: 'stock' }) }
  }
  return value
}

interface RowParseResult {
  input: ProductCreateInput | null
  issues: ValidationIssue[]
}

/** 按 `field_map` 把一行转成创建入参；`category_params.*` 多值用 `|` 拆。 */
export function parseRow(headers: string[], cells: string[], fieldMap: Record<string, string>): RowParseResult {
  const issues: ValidationIssue[] = []
  const input: ProductCreateInput = { name: '', category_id: '' }
  const categoryParams: Record<string, string | string[]> = {}

  headers.forEach((header, index) => {
    const raw = cells[index] ?? ''
    const target = fieldMap[header]
    if (!target) return
    const resolved = resolveFieldTarget(target)
    if (resolved.kind === 'ignore' || resolved.kind === 'invalid') return

    if (resolved.kind === 'category_param') {
      const values = parseMultiValue(raw)
      if (values.length === 1) categoryParams[resolved.paramId] = values[0]!
      else if (values.length > 1) categoryParams[resolved.paramId] = values
      return
    }

    switch (resolved.field) {
      case 'price': {
        const parsed = parsePriceIssue(raw)
        if (typeof parsed === 'number') input.price = parsed
        else issues.push(parsed.issue)
        return
      }
      case 'stock': {
        if (raw.trim().length === 0) {
          input.stock = 0
          issues.push(
            makeIssue('REQUIRED_MISSING', 'STOCK 为空，按 0 入库（0 不算空值，套模板不会填充）', {
              field: 'stock',
              severity: 'warning',
            }),
          )
          return
        }
        const parsed = parseStockIssue(raw)
        if (typeof parsed === 'number') input.stock = parsed
        else issues.push(parsed.issue)
        return
      }
      case 'name':
        input.name = raw.trim()
        return
      case 'sygnatura':
        input.sygnatura = raw.trim()
        return
      case 'gtin':
        input.gtin = raw.trim() || null
        return
      case 'brand':
        input.brand = raw.trim() || undefined
        return
      case 'category_path':
        input.category_path = raw.trim() || null
        return
      case 'category_id':
        input.category_id = raw.trim()
        return
      case 'manufacturer_code':
        input.manufacturer_code = raw.trim() || null
        return
      case 'description':
        input.description = raw
        return
      case 'description_language':
        if (raw.trim()) input.description_language = raw.trim() as ProductCreateInput['description_language']
        return
      case 'offer_product_mode':
        if (raw.trim()) input.offer_product_mode = raw.trim() as ProductCreateInput['offer_product_mode']
        return
      case 'condition':
        if (raw.trim()) input.condition = raw.trim() as ProductCreateInput['condition']
        return
      case 'package_condition':
        if (raw.trim()) input.package_condition = raw.trim() as ProductCreateInput['package_condition']
        return
      default:
        return
    }
  })

  if (Object.keys(categoryParams).length > 0) input.category_params = categoryParams

  if (!input.name) issues.push(makeIssue('REQUIRED_MISSING', '标题（NAME）不能为空', { field: 'name' }))
  if (!input.sygnatura) {
    issues.push(makeIssue('REQUIRED_MISSING', '内部标识（EXTERNAL_ID）不能为空', { field: 'sygnatura' }))
  }
  if (!input.gtin) issues.push(makeIssue('REQUIRED_MISSING', 'GTIN 不能为空', { field: 'gtin' }))
  if (!input.category_path) {
    issues.push(
      makeIssue('REQUIRED_MISSING', '类目路径（CATEGORY）为空，按空值入库', {
        field: 'category_path',
        severity: 'warning',
      }),
    )
  }
  // `CATEGORY` 为空时 `category_id` 落 `NULL`（0003 起可空），`category_path` 同样保持 null。
  if (!input.category_id) input.category_id = null

  const structural = validateProductCreateInput(input)
  issues.push(...structural.issues)

  return { input: issues.some((issue) => issue.severity === 'error') ? null : input, issues }
}

function buildDraftProduct(input: ProductCreateInput, now: string): Product {
  const defaults = applyCreateDefaults(input)
  return {
    product_id: 'preview',
    sygnatura: input.sygnatura ?? '',
    sygnatura_manual_override: false,
    product_status: 'draft',
    created_at: now,
    updated_at: now,
    ...defaults,
    // 模板“只补空”按 CSV 实际提供的值判断，不能被创建默认值（如 `bez marki`）挡住。
    brand: input.brand ?? '',
    condition: (input.condition ?? '') as Product['condition'],
    description: input.description ?? null,
    description_language: (input.description_language ?? '') as Product['description_language'],
    manufacturer_code: input.manufacturer_code ?? null,
    package_condition: input.package_condition ?? null,
    listing_settings: input.listing_settings ?? null,
  }
}

/** 复用模板预览逻辑给导入行补空；`price`/`gtin`/`sygnatura`/`safety_info` 永不写入。 */
export function applyTemplateToInput(
  template: ProductTemplate,
  input: ProductCreateInput,
): ProductCreateInput {
  const now = new Date().toISOString()
  const draft = buildDraftProduct(input, now)
  const { patches } = validateTemplateApply(template, draft, { overwrite_existing: false })
  const next: ProductCreateInput = { ...input }
  for (const patch of patches) {
    if (!TEMPLATE_APPLY_FIELDS.has(patch.field)) continue
    const value = patch.new_value as never
    ;(next as unknown as Record<string, unknown>)[patch.field] = value
  }
  return next
}

function loadTemplate(db: DatabaseSync, templateId: string | null | undefined): ProductTemplate | null {
  if (!templateId) return null
  const template = getTemplate(db, templateId)
  if (!template) throw new ServiceError('REQUIRED_MISSING', `模板不存在：${templateId}`)
  return template
}

function lookupSygnatura(db: DatabaseSync, sygnatura: string): { deleted_at: string | null } | null {
  const row = db.prepare('SELECT deleted_at FROM products WHERE sygnatura = ?').get(sygnatura) as
    | { deleted_at: string | null }
    | undefined
  return row ?? null
}

interface EvaluatedRow {
  preview: ImportPreviewRow
  input: ProductCreateInput | null
}

function evaluate(
  db: DatabaseSync,
  parsed: { headers: string[]; rows: string[][] },
  fieldMap: Record<string, string>,
  template: ProductTemplate | null,
  seen: Set<string>,
): EvaluatedRow[] {
  return parsed.rows.map((cells, index) => {
    const rowNumber = index + 2
    const result = parseRow(parsed.headers, cells, fieldMap)
    const preview: ImportPreviewRow = {
      row: rowNumber,
      sygnatura: String(result.input?.sygnatura ?? ''),
      name: String(result.input?.name ?? ''),
      status: 'ok',
      issues: result.issues,
    }
    if (!result.input) return { preview: { ...preview, status: 'error' }, input: null }

    const input = template ? applyTemplateToInput(template, result.input) : result.input
    const existing = lookupSygnatura(db, input.sygnatura ?? '')
    if (existing && existing.deleted_at !== null) {
      return {
        preview: {
          ...preview,
          status: 'conflict',
          issues: [
            ...preview.issues,
            makeIssue('SYGNATURA_DUPLICATE', '该 EXTERNAL_ID 已存在且已删除，导入不复活、不覆盖', {
              field: 'sygnatura',
            }),
          ],
        },
        input: null,
      }
    }
    if (existing || seen.has(input.sygnatura ?? '')) {
      return {
        preview: {
          ...preview,
          status: 'duplicate',
          issues: [
            ...preview.issues,
            makeIssue('SYGNATURA_DUPLICATE', '该 EXTERNAL_ID 已存在，跳过该行', { field: 'sygnatura' }),
          ],
        },
        input: null,
      }
    }
    seen.add(input.sygnatura ?? '')
    return { preview, input }
  })
}

function columnForField(fieldMap: Record<string, string>, field?: string | null): string {
  if (!field) return ''
  for (const [header, target] of Object.entries(fieldMap)) {
    const resolved = resolveFieldTarget(target)
    if (resolved.kind === 'product' && resolved.field === field) return header
  }
  return ''
}

export function previewImport(db: DatabaseSync, input: CsvSourceInput & { limit?: number }): ImportPreviewResult {
  validateMapping(input.fieldMap)
  const parsed = readParsed(input)
  const template = loadTemplate(db, input.applyTemplateId)
  const rows = evaluate(db, parsed, input.fieldMap, template, new Set())
  const limit = input.limit && input.limit > 0 ? input.limit : 50

  return {
    total: rows.length,
    preview_rows: rows.slice(0, limit).map((row) => row.preview),
    error_count: rows.filter((row) => row.preview.status === 'error').length,
    duplicate_count: rows.filter((row) => row.preview.status === 'duplicate').length,
    conflict_count: rows.filter((row) => row.preview.status === 'conflict').length,
  }
}

export async function commitImport(
  db: DatabaseSync,
  input: CsvSourceInput,
  deviceId: string,
): Promise<ImportCommitResult> {
  validateMapping(input.fieldMap)
  const parsed = readParsed(input)
  const template = loadTemplate(db, input.applyTemplateId)
  const rows = evaluate(db, parsed, input.fieldMap, template, new Set())

  let created = 0
  let failed = 0
  const errors: ImportRowIssue[] = []

  const pushIssues = (row: ImportPreviewRow) => {
    for (const issue of row.issues) {
      errors.push({
        row: row.row,
        csv_column: columnForField(input.fieldMap, issue.field),
        field: issue.field ?? null,
        code: issue.code,
        message: issue.message,
        raw_value: '',
      })
    }
  }

  for (const row of rows) {
    if (!row.input) {
      failed += 1
      pushIssues(row.preview)
      continue
    }
    try {
      await createProduct(db, row.input, deviceId, { source: 'import' })
      created += 1
    } catch (error) {
      failed += 1
      const issues = error instanceof ServiceError ? error.issues : []
      if (issues.length > 0) {
        pushIssues({ ...row.preview, issues })
      } else {
        errors.push({
          row: row.preview.row,
          csv_column: '',
          field: null,
          code: 'INPUT_INVALID',
          message: error instanceof Error ? error.message : String(error),
          raw_value: '',
        })
      }
    }
  }

  return { created, failed, errors }
}
