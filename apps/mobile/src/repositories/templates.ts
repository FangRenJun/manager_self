import {
  nextTemplateVersion,
  validateTemplate,
  validateTemplateApply,
  validateTemplateMatch,
} from '@allegro/core/web'
import type {
  CategoryParamDef,
  Product,
  ProductTemplate,
  TemplateFieldPolicy,
  TemplateMatchRules,
  TemplateType,
  TemplateValidationContext,
  ValidationIssue,
} from '@allegro/core/web'

import { ulid } from '../db/ids'
import { mapProductRow, mapTemplateRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'
import { logFieldChange } from './changeLog'

/** 模板操作错误：与商品仓储的 `MobileInputError` 同构，带 `code` 与校验 `issues`。 */
export class TemplateOpError extends Error {
  readonly code: string
  readonly issues: ValidationIssue[]

  constructor(code: string, message: string, issues: ValidationIssue[] = []) {
    super(message)
    this.name = 'TemplateOpError'
    this.code = code
    this.issues = issues
  }
}

export interface TemplateInput {
  name: string
  template_type: TemplateType
  priority: number
  match_rules: TemplateMatchRules
  defaults: Record<string, unknown>
  category_defaults: Record<string, Product['category_params']>
  field_policies: Record<string, TemplateFieldPolicy>
  manufacturer_profile_id: string | null
  responsible_person_profile_id: string | null
  safety_info_template_id: string | null
}

export type TemplatePatch = Partial<TemplateInput>

export interface TemplateApplyChange {
  field: string
  policy: string | null
  currentValue: unknown
  templateValue: unknown
  action: 'apply' | 'keep' | 'skip'
  reason?: string
}

export interface TemplateApplyPreviewItem {
  productId: string
  sygnatura: string
  name: string
  changes: TemplateApplyChange[]
  applyCount: number
}

export interface TemplateApplySummary {
  appliedProducts: number
  appliedFields: number
  skippedProducts: number
}

export interface MatchedProduct {
  product_id: string
  sygnatura: string
  name: string
  brand: string
}

const MATCH_RULE_KEYS: ReadonlyArray<keyof TemplateMatchRules> = [
  'category_ids',
  'brand',
  'sygnatura_prefixes',
  'name_keywords',
]

/** 批量应用可写列白名单（与桌面 `templateWriteService` 完全一致）：`price`/`gtin`/`sygnatura` 永不由模板写入。 */
const APPLY_COLUMNS: Record<string, string> = {
  name: 'name',
  category_id: 'category_id',
  category_path: 'category_path',
  offer_product_mode: 'offer_product_mode',
  brand: 'brand',
  condition: 'condition',
  manufacturer_code: 'manufacturer_code',
  package_condition: 'package_condition',
  stock: 'stock',
  description: 'description',
  description_language: 'description_language',
  safety_info: 'safety_info',
  manufacturer_profile_id: 'manufacturer_profile_id',
  responsible_person_profile_id: 'responsible_person_profile_id',
}

function newTemplateId(): string {
  return `tpl_${ulid().toLowerCase()}`
}

export function assertMatchRules(rules: TemplateMatchRules): void {
  if (rules === null || typeof rules !== 'object' || Array.isArray(rules)) {
    throw new TemplateOpError('INPUT_INVALID', 'match_rules 必须为对象')
  }
  for (const key of Object.keys(rules)) {
    if (!(MATCH_RULE_KEYS as readonly string[]).includes(key)) {
      throw new TemplateOpError('INPUT_INVALID', `match_rules 出现未知键 ${key}`)
    }
    const value = rules[key as keyof TemplateMatchRules]
    if (value === undefined) continue
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || entry.length === 0)) {
      throw new TemplateOpError('INPUT_INVALID', `match_rules.${key} 必须为非空字符串数组`)
    }
  }
}

export async function listTemplates(db: MobileDb): Promise<ProductTemplate[]> {
  const rows = await db.query(
    'SELECT * FROM product_templates ORDER BY template_type ASC, priority DESC, created_at ASC',
  )
  return rows.map(mapTemplateRow)
}

export async function getTemplate(db: MobileDb, templateId: string): Promise<ProductTemplate | null> {
  const rows = await db.query('SELECT * FROM product_templates WHERE template_id = ?', [templateId])
  const row = rows[0]
  return row ? mapTemplateRow(row) : null
}

/**
 * 移动端异步预取版校验上下文（桌面 `buildTemplateValidationContext` 同口径）：
 * `TemplateValidationContext` 回调是同步的，先把候选集合查成 Set/Map 再构造。
 */
export async function buildTemplateValidationContext(db: MobileDb): Promise<TemplateValidationContext> {
  const [profileRows, safetyRows, categoryRows, defRows] = await Promise.all([
    db.query(
      'SELECT profile_id FROM manufacturer_profiles UNION SELECT profile_id FROM responsible_person_profiles',
    ),
    db.query('SELECT template_id FROM safety_info_templates'),
    db.query(
      "SELECT DISTINCT category_id FROM category_param_defs UNION SELECT DISTINCT category_id FROM products WHERE category_id IS NOT NULL AND category_id <> ''",
    ),
    db.query('SELECT * FROM category_param_defs ORDER BY category_id, sort_order'),
  ])

  const profiles = new Set(profileRows.map((row) => String(row.profile_id)))
  const safetyTemplates = new Set(safetyRows.map((row) => String(row.template_id)))
  const categories = new Set(
    categoryRows.map((row) => String(row.category_id)).filter((id) => id.length > 0),
  )

  const defsByCategory: Record<string, CategoryParamDef[]> = {}
  for (const row of defRows) {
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
    ;(defsByCategory[categoryId] ??= []).push(def)
  }

  return {
    profileExists: (id) => profiles.has(id),
    safetyInfoTemplateExists: (id) => safetyTemplates.has(id),
    categoryExists: (id) => categories.has(id),
    defsByCategory,
  }
}

async function writeTemplateRow(db: MobileDb, template: ProductTemplate): Promise<void> {
  await db.run(
    `INSERT INTO product_templates
      (template_id, name, template_type, priority, match_rules, defaults, category_defaults, field_policies,
       manufacturer_profile_id, responsible_person_profile_id, safety_info_template_id, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (template_id) DO UPDATE SET
       name = excluded.name,
       template_type = excluded.template_type,
       priority = excluded.priority,
       match_rules = excluded.match_rules,
       defaults = excluded.defaults,
       category_defaults = excluded.category_defaults,
       field_policies = excluded.field_policies,
       manufacturer_profile_id = excluded.manufacturer_profile_id,
       responsible_person_profile_id = excluded.responsible_person_profile_id,
       safety_info_template_id = excluded.safety_info_template_id,
       version = excluded.version,
       updated_at = excluded.updated_at`,
    [
      template.template_id,
      template.name,
      template.template_type,
      template.priority,
      JSON.stringify(template.match_rules),
      JSON.stringify(template.defaults),
      JSON.stringify(template.category_defaults),
      JSON.stringify(template.field_policies),
      template.manufacturer_profile_id,
      template.responsible_person_profile_id,
      template.safety_info_template_id,
      template.version,
      template.created_at,
      template.updated_at,
    ],
  )
}

async function validateOrThrow(db: MobileDb, template: ProductTemplate): Promise<void> {
  const ctx = await buildTemplateValidationContext(db)
  const result = validateTemplate(template, ctx)
  if (!result.ok) throw new TemplateOpError('TEMPLATE_INVALID', '模板校验失败', result.issues)
}

export async function createTemplate(
  db: MobileDb,
  input: TemplateInput,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<ProductTemplate> {
  assertMatchRules(input.match_rules)
  const template: ProductTemplate = {
    template_id: newTemplateId(),
    name: input.name,
    template_type: input.template_type,
    priority: input.priority,
    match_rules: input.match_rules,
    defaults: input.defaults,
    category_defaults: input.category_defaults,
    field_policies: input.field_policies,
    manufacturer_profile_id: input.manufacturer_profile_id,
    responsible_person_profile_id: input.responsible_person_profile_id,
    safety_info_template_id: input.safety_info_template_id,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  if (template.name.trim().length === 0) throw new TemplateOpError('INPUT_INVALID', '模板名称不能为空')
  await validateOrThrow(db, template)

  await db.transaction(async () => {
    await writeTemplateRow(db, template)
    await logFieldChange(db, {
      entity_type: 'product_template',
      entity_id: template.template_id,
      field: '__entity__',
      action: 'create',
      old_value: null,
      new_value: { name: template.name, version: template.version },
      device_id: deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
  return template
}

export async function updateTemplate(
  db: MobileDb,
  templateId: string,
  patch: TemplatePatch,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<ProductTemplate> {
  const current = await getTemplate(db, templateId)
  if (!current) throw new TemplateOpError('ENTITY_NOT_FOUND', `模板不存在：${templateId}`)
  if (patch.match_rules !== undefined) assertMatchRules(patch.match_rules)

  const next: ProductTemplate = {
    ...current,
    ...patch,
    template_id: current.template_id,
    created_at: current.created_at,
    version: nextTemplateVersion(current.version),
    updated_at: now,
  }
  if (next.name.trim().length === 0) throw new TemplateOpError('INPUT_INVALID', '模板名称不能为空')
  await validateOrThrow(db, next)

  const changes = (Object.keys(patch) as Array<keyof TemplatePatch>)
    .filter((field) => patch[field] !== undefined)
    .filter(
      (field) =>
        JSON.stringify(current[field as keyof ProductTemplate]) !==
        JSON.stringify(next[field as keyof ProductTemplate]),
    )
    .map((field) => ({
      field,
      oldValue: current[field as keyof ProductTemplate],
      newValue: next[field as keyof ProductTemplate],
    }))

  await db.transaction(async () => {
    await writeTemplateRow(db, next)
    for (const change of changes) {
      await logFieldChange(db, {
        entity_type: 'product_template',
        entity_id: templateId,
        field: change.field,
        action: 'update',
        old_value: change.oldValue,
        new_value: change.newValue,
        device_id: deviceId,
        source: 'mobile',
        changed_at: now,
      })
    }
  })
  return next
}

export async function deleteTemplate(
  db: MobileDb,
  templateId: string,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<void> {
  const current = await getTemplate(db, templateId)
  if (!current) throw new TemplateOpError('ENTITY_NOT_FOUND', `模板不存在：${templateId}`)
  const exported = await db.query('SELECT 1 AS hit FROM export_jobs WHERE template_id = ? LIMIT 1', [
    templateId,
  ])
  if (exported.length > 0) throw new TemplateOpError('PROFILE_IN_USE', '模板已被导出任务引用，无法删除')

  await db.transaction(async () => {
    await db.run('DELETE FROM product_templates WHERE template_id = ?', [templateId])
    await logFieldChange(db, {
      entity_type: 'product_template',
      entity_id: templateId,
      field: '__entity__',
      action: 'delete',
      old_value: { name: current.name, version: current.version },
      new_value: null,
      device_id: deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
}

/** 按模板 `match_rules` 过滤未删除商品（core `validateTemplateMatch`，无规则 = 全匹配）。 */
export async function matchTemplateProducts(
  db: MobileDb,
  templateId: string,
): Promise<MatchedProduct[]> {
  const template = await getTemplate(db, templateId)
  if (!template) throw new TemplateOpError('ENTITY_NOT_FOUND', `模板不存在：${templateId}`)
  const rows = await db.query('SELECT * FROM products WHERE deleted_at IS NULL ORDER BY updated_at DESC')
  return rows
    .map(mapProductRow)
    .filter((product) => validateTemplateMatch(template, product).ok)
    .map((product) => ({
      product_id: product.product_id,
      sygnatura: product.sygnatura,
      name: product.name,
      brand: product.brand,
    }))
}

async function readProduct(db: MobileDb, productId: string): Promise<Product> {
  const rows = await db.query('SELECT * FROM products WHERE product_id = ?', [productId])
  const row = rows[0]
  if (!row) throw new TemplateOpError('ENTITY_NOT_FOUND', `商品不存在：${productId}`)
  const product = mapProductRow(row)
  if (product.deleted_at !== null) throw new TemplateOpError('ENTITY_DELETED', '商品已删除，不能套用模板')
  return product
}

function displayValue(template: ProductTemplate, field: string): unknown {
  if (field in template.defaults) return template.defaults[field]
  if (field === 'manufacturer_profile_id') return template.manufacturer_profile_id
  if (field === 'responsible_person_profile_id') return template.responsible_person_profile_id
  return null
}

/** 预览单商品：`apply` 行来自 core `validateTemplateApply`，其余行只用于展示跳过/保留原因。 */
function previewProduct(
  template: ProductTemplate,
  product: Product,
  overwriteExisting: boolean,
): TemplateApplyPreviewItem {
  const { patches } = validateTemplateApply(template, product, { overwrite_existing: overwriteExisting })
  const patchByField = new Map(patches.map((patch) => [patch.field, patch]))
  const current = product as unknown as Record<string, unknown>
  const fields = new Set<string>([
    ...Object.keys(template.defaults).filter(
      (field) => field !== 'sygnatura_prefix' && field !== 'sygnatura_digits',
    ),
    'manufacturer_profile_id',
    'responsible_person_profile_id',
  ])

  const changes: TemplateApplyChange[] = []
  for (const field of fields) {
    const policy = (template.field_policies[field] as TemplateFieldPolicy | undefined) ?? null
    const patch = patchByField.get(field)
    if (patch) {
      changes.push({
        field,
        policy,
        currentValue: current[field] ?? null,
        templateValue: patch.new_value,
        action: 'apply',
      })
      continue
    }
    const templateValue = displayValue(template, field)
    if (policy === null || policy === 'empty' || policy === 'prefix_auto') {
      changes.push({ field, policy, currentValue: current[field] ?? null, templateValue, action: 'skip', reason: '模板未设值' })
      continue
    }
    if (policy === 'must_fill') {
      changes.push({ field, policy, currentValue: current[field] ?? null, templateValue, action: 'skip', reason: '必须手填' })
      continue
    }
    if (policy === 'prefill') {
      changes.push({ field, policy, currentValue: current[field] ?? null, templateValue, action: 'skip', reason: '预填仅在新建生效' })
      continue
    }
    changes.push({ field, policy, currentValue: current[field] ?? null, templateValue, action: 'keep', reason: '保留（非空）' })
  }

  return {
    productId: product.product_id,
    sygnatura: product.sygnatura,
    name: product.name,
    changes,
    applyCount: changes.filter((change) => change.action === 'apply').length,
  }
}

export async function previewTemplateApply(
  db: MobileDb,
  payload: { templateId: string; productIds: string[]; overwriteExisting: boolean },
): Promise<TemplateApplyPreviewItem[]> {
  const template = await getTemplate(db, payload.templateId)
  if (!template) throw new TemplateOpError('ENTITY_NOT_FOUND', `模板不存在：${payload.templateId}`)
  await validateOrThrow(db, template)

  const items: TemplateApplyPreviewItem[] = []
  for (const productId of payload.productIds) {
    items.push(previewProduct(template, await readProduct(db, productId), payload.overwriteExisting))
  }
  return items
}

/** 单事务写入所有商品；模板版本不变，每个字段写一条 `change_logs`（`source='mobile'`）。 */
export async function applyTemplate(
  db: MobileDb,
  payload: { templateId: string; productIds: string[]; overwriteExisting: boolean },
  deviceId: string,
  now = new Date().toISOString(),
): Promise<TemplateApplySummary> {
  const template = await getTemplate(db, payload.templateId)
  if (!template) throw new TemplateOpError('ENTITY_NOT_FOUND', `模板不存在：${payload.templateId}`)
  await validateOrThrow(db, template)

  const summary: TemplateApplySummary = { appliedProducts: 0, appliedFields: 0, skippedProducts: 0 }

  await db.transaction(async () => {
    for (const productId of payload.productIds) {
      const product = await readProduct(db, productId)
      const { patches } = validateTemplateApply(template, product, {
        overwrite_existing: payload.overwriteExisting,
      })
      const writable = patches.filter((patch) => APPLY_COLUMNS[patch.field])
      if (writable.length === 0) {
        summary.skippedProducts += 1
        continue
      }
      for (const patch of writable) {
        await db.run(
          `UPDATE products SET ${APPLY_COLUMNS[patch.field]} = ?, updated_at = ? WHERE product_id = ?`,
          [patch.new_value === undefined ? null : patch.new_value, now, productId],
        )
        await logFieldChange(db, {
          entity_type: 'product',
          entity_id: productId,
          field: patch.field,
          action: 'update',
          old_value: patch.base_value ?? null,
          new_value: patch.new_value ?? null,
          device_id: deviceId,
          source: 'mobile',
          changed_at: now,
        })
        summary.appliedFields += 1
      }
      summary.appliedProducts += 1
    }
  })
  return summary
}
