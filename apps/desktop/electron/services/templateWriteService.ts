import type { DatabaseSync } from 'node:sqlite'

import { nextTemplateVersion, validateTemplate, validateTemplateApply } from '@allegro/core'
import type {
  CategoryParams,
  ProductTemplate,
  TemplateFieldPolicy,
  TemplateMatchRules,
  TemplateType,
  TemplateValidationContext,
} from '@allegro/core'

import { buildTemplateValidationContext } from '../db/validation-context'
import { ServiceError } from './errors'
import { logFieldChange } from './logService'
import { getTemplate, listTemplates } from './templateService'
import { mapProductRow } from './types'

export interface TemplateInput {
  name: string
  template_type: TemplateType
  priority: number
  match_rules: TemplateMatchRules
  defaults: Record<string, unknown>
  category_defaults: Record<string, CategoryParams>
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

const MATCH_RULE_KEYS: ReadonlyArray<keyof TemplateMatchRules> = [
  'category_ids',
  'brand',
  'sygnatura_prefixes',
  'name_keywords',
]

/** 批量应用可写列白名单：`price`/`gtin`/`sygnatura` 永不由模板批量写入。 */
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

function nowIso(): string {
  return new Date().toISOString()
}

function newTemplateId(): string {
  return `tpl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function assertMatchRules(rules: TemplateMatchRules): void {
  if (rules === null || typeof rules !== 'object' || Array.isArray(rules)) {
    throw new ServiceError('INPUT_INVALID', 'match_rules 必须为对象')
  }
  for (const key of Object.keys(rules)) {
    if (!(MATCH_RULE_KEYS as readonly string[]).includes(key)) {
      throw new ServiceError('INPUT_INVALID', `match_rules 出现未知键 ${key}`)
    }
    const value = rules[key as keyof TemplateMatchRules]
    if (value === undefined) continue
    if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || entry.length === 0)) {
      throw new ServiceError('INPUT_INVALID', `match_rules.${key} 必须为非空字符串数组`)
    }
  }
}

function validateOrThrow(template: ProductTemplate, ctx: TemplateValidationContext): void {
  const result = validateTemplate(template, ctx)
  if (!result.ok) throw new ServiceError('TEMPLATE_INVALID', '模板校验失败', result.issues)
}

function writeTemplateRow(db: DatabaseSync, template: ProductTemplate): void {
  db.prepare(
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
  ).run(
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
  )
}

export function createTemplate(db: DatabaseSync, input: TemplateInput, deviceId: string): ProductTemplate {
  assertMatchRules(input.match_rules)
  const now = nowIso()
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
  if (template.name.trim().length === 0) throw new ServiceError('INPUT_INVALID', '模板名称不能为空')
  validateOrThrow(template, buildTemplateValidationContext(db))

  db.exec('BEGIN')
  try {
    writeTemplateRow(db, template)
    logFieldChange(db, {
      entity_type: 'product_template',
      entity_id: template.template_id,
      field: '__entity__',
      action: 'create',
      old_value: null,
      new_value: { name: template.name, version: template.version },
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return template
}

export function updateTemplate(
  db: DatabaseSync,
  templateId: string,
  patch: TemplatePatch,
  deviceId: string,
): ProductTemplate {
  const current = getTemplate(db, templateId)
  if (!current) throw new ServiceError('ENTITY_NOT_FOUND', `模板不存在：${templateId}`)
  if (patch.match_rules !== undefined) assertMatchRules(patch.match_rules)

  const now = nowIso()
  const next: ProductTemplate = {
    ...current,
    ...patch,
    template_id: current.template_id,
    created_at: current.created_at,
    version: nextTemplateVersion(current.version),
    updated_at: now,
  }
  if (next.name.trim().length === 0) throw new ServiceError('INPUT_INVALID', '模板名称不能为空')
  validateOrThrow(next, buildTemplateValidationContext(db))

  const changes = (Object.keys(patch) as Array<keyof TemplatePatch>)
    .filter((field) => patch[field] !== undefined)
    .filter((field) => JSON.stringify(current[field as keyof ProductTemplate]) !== JSON.stringify(next[field as keyof ProductTemplate]))
    .map((field) => ({ field, oldValue: current[field as keyof ProductTemplate], newValue: next[field as keyof ProductTemplate] }))

  db.exec('BEGIN')
  try {
    writeTemplateRow(db, next)
    for (const change of changes) {
      logFieldChange(db, {
        entity_type: 'product_template',
        entity_id: templateId,
        field: change.field,
        action: 'update',
        old_value: change.oldValue,
        new_value: change.newValue,
        device_id: deviceId,
        source: 'desktop',
        changed_at: now,
      })
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return next
}

export function deleteTemplate(db: DatabaseSync, templateId: string, deviceId: string): void {
  const current = getTemplate(db, templateId)
  if (!current) throw new ServiceError('ENTITY_NOT_FOUND', `模板不存在：${templateId}`)
  const exported = db.prepare('SELECT 1 AS hit FROM export_jobs WHERE template_id = ? LIMIT 1').get(templateId)
  if (exported) throw new ServiceError('PROFILE_IN_USE', '模板已被导出任务引用，无法删除')

  const now = nowIso()
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM product_templates WHERE template_id = ?').run(templateId)
    logFieldChange(db, {
      entity_type: 'product_template',
      entity_id: templateId,
      field: '__entity__',
      action: 'delete',
      old_value: { name: current.name, version: current.version },
      new_value: null,
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function readProduct(db: DatabaseSync, productId: string) {
  const row = db.prepare('SELECT * FROM products WHERE product_id = ?').get(productId) as
    | Record<string, unknown>
    | undefined
  if (!row) throw new ServiceError('ENTITY_NOT_FOUND', `商品不存在：${productId}`)
  const product = mapProductRow(row)
  if (product.deleted_at !== null) throw new ServiceError('ENTITY_DELETED', '商品已删除，不能套用模板')
  return product
}

function displayValue(template: ProductTemplate, field: string): unknown {
  if (field in template.defaults) return template.defaults[field]
  if (field === 'manufacturer_profile_id') return template.manufacturer_profile_id
  if (field === 'responsible_person_profile_id') return template.responsible_person_profile_id
  return null
}

/** 预览单商品：`applied` 行为来自 core `validateTemplateApply`，其余行只用于展示跳过原因。 */
function previewProduct(
  template: ProductTemplate,
  product: ReturnType<typeof mapProductRow>,
  overwriteExisting: boolean,
): TemplateApplyPreviewItem {
  const { patches } = validateTemplateApply(template, product, { overwrite_existing: overwriteExisting })
  const patchByField = new Map(patches.map((patch) => [patch.field, patch]))
  const current = product as unknown as Record<string, unknown>
  const fields = new Set<string>([
    ...Object.keys(template.defaults).filter((field) => field !== 'sygnatura_prefix' && field !== 'sygnatura_digits'),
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

export function previewTemplateApply(
  db: DatabaseSync,
  payload: { templateId: string; productIds: string[]; overwriteExisting: boolean },
): TemplateApplyPreviewItem[] {
  const template = getTemplate(db, payload.templateId)
  if (!template) throw new ServiceError('ENTITY_NOT_FOUND', `模板不存在：${payload.templateId}`)
  validateOrThrow(template, buildTemplateValidationContext(db))
  return payload.productIds.map((productId) =>
    previewProduct(template, readProduct(db, productId), payload.overwriteExisting),
  )
}

/** 单事务写入所有商品；模板版本不变，每个字段写一条 `change_logs`。 */
export function applyTemplate(
  db: DatabaseSync,
  payload: { templateId: string; productIds: string[]; overwriteExisting: boolean },
  deviceId: string,
): TemplateApplySummary {
  const template = getTemplate(db, payload.templateId)
  if (!template) throw new ServiceError('ENTITY_NOT_FOUND', `模板不存在：${payload.templateId}`)
  validateOrThrow(template, buildTemplateValidationContext(db))

  const now = nowIso()
  const summary: TemplateApplySummary = { appliedProducts: 0, appliedFields: 0, skippedProducts: 0 }

  db.exec('BEGIN')
  try {
    for (const productId of payload.productIds) {
      const product = readProduct(db, productId)
      const { patches } = validateTemplateApply(template, product, { overwrite_existing: payload.overwriteExisting })
      const writable = patches.filter((patch) => APPLY_COLUMNS[patch.field])
      if (writable.length === 0) {
        summary.skippedProducts += 1
        continue
      }
      for (const patch of writable) {
        db.prepare(`UPDATE products SET ${APPLY_COLUMNS[patch.field]} = ?, updated_at = ? WHERE product_id = ?`).run(
          patch.new_value === undefined ? null : (patch.new_value as never),
          now,
          productId,
        )
        logFieldChange(db, {
          entity_type: 'product',
          entity_id: productId,
          field: patch.field,
          action: 'update',
          old_value: patch.base_value ?? null,
          new_value: patch.new_value ?? null,
          device_id: deviceId,
          source: 'desktop',
          changed_at: now,
        })
        summary.appliedFields += 1
      }
      summary.appliedProducts += 1
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return summary
}

export function listTemplatesForUi(db: DatabaseSync): ProductTemplate[] {
  return listTemplates(db)
}
