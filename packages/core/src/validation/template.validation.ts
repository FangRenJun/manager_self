import {
  SYGNATURA_DIGITS_MAX,
  SYGNATURA_DIGITS_MIN,
  TEMPLATE_DEFAULTS_ALLOWED_KEYS,
  TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS,
  TEMPLATE_FORBIDDEN_FIELDS,
} from '../constants'
import { FIELD_POLICY_FIELD_RESTRICTIONS, FIELD_POLICY_STRATEGY_RESTRICTIONS } from '../constants'
import type { TemplateFieldPolicy } from '../enums'
import type {
  CategoryParamValue,
  FieldPatch,
  Product,
  ProductTemplate,
  TemplateValidationContext,
  ValidationIssue,
  ValidationResult,
} from '../types'
import { isEmptyValue, makeIssue, toResult } from './issue'
import { validateCategoryParamValue } from './category-param.validation'
import { listingSettingsSchema } from '../schemas/product.schema'

const DEFAULT_FORBIDDEN = new Set<string>(TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS)
const DEFAULT_ALLOWED = new Set<string>(TEMPLATE_DEFAULTS_ALLOWED_KEYS)
const POLICY_FORBIDDEN = new Set<string>(TEMPLATE_FORBIDDEN_FIELDS)

function checkDefaults(defaults: Record<string, unknown>): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  for (const [key, value] of Object.entries(defaults)) {
    if (DEFAULT_FORBIDDEN.has(key)) {
      issues.push(makeIssue('TEMPLATE_FORBIDDEN_DEFAULT', `defaults 不得包含 ${key}`, { field: key }))
      continue
    }
    if (!DEFAULT_ALLOWED.has(key)) {
      issues.push(makeIssue('TEMPLATE_UNKNOWN_FIELD', `defaults 出现未知键 ${key}`, { field: key }))
      continue
    }
    if (key === 'sygnatura_digits') {
      const valid =
        typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= SYGNATURA_DIGITS_MIN &&
        value <= SYGNATURA_DIGITS_MAX
      if (!valid) {
        issues.push(
          makeIssue('TEMPLATE_DEFAULTS_INVALID', 'sygnatura_digits 必须为 1–10 的整数', {
            field: key,
          }),
        )
      }
    }
    if (key === 'sygnatura_prefix' && typeof value !== 'string') {
      issues.push(makeIssue('TEMPLATE_DEFAULTS_INVALID', 'sygnatura_prefix 必须为字符串', { field: key }))
    }
    if (key === 'listing_settings') {
      const parsed = listingSettingsSchema.safeParse(value)
      if (!parsed.success) {
        issues.push(
          makeIssue('TEMPLATE_DEFAULTS_INVALID', 'listing_settings 结构非法（固定项须为枚举 code）', {
            field: key,
          }),
        )
      }
    }
  }
  return issues
}

function checkPolicies(policies: Record<string, TemplateFieldPolicy>): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  for (const [field, policy] of Object.entries(policies)) {
    if (POLICY_FORBIDDEN.has(field)) {
      issues.push(makeIssue('TEMPLATE_FORBIDDEN_FIELD', `field_policies 不得包含 ${field}`, { field }))
      continue
    }
    const fieldRestriction = FIELD_POLICY_FIELD_RESTRICTIONS[field]
    if (fieldRestriction && !fieldRestriction.includes(policy)) {
      issues.push(
        makeIssue('TEMPLATE_POLICY_NOT_ALLOWED', `${field} 不允许策略 ${policy}`, { field }),
      )
      continue
    }
    const strategyRestriction = FIELD_POLICY_STRATEGY_RESTRICTIONS[policy]
    if (strategyRestriction && !strategyRestriction.includes(field)) {
      issues.push(
        makeIssue('TEMPLATE_POLICY_NOT_ALLOWED', `${field} 不允许策略 ${policy}`, { field }),
      )
    }
  }
  return issues
}

function checkReferences(
  template: ProductTemplate,
  ctx?: TemplateValidationContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const policies = template.field_policies

  if (Object.values(policies).includes('profile_ref')) {
    const ids = [template.manufacturer_profile_id, template.responsible_person_profile_id].filter(
      (id): id is string => Boolean(id),
    )
    if (ids.length === 0) {
      issues.push(
        makeIssue('TEMPLATE_PROFILE_REF_INVALID', 'profile_ref 至少需要一个非空档案引用', {
          field: 'field_policies',
        }),
      )
    } else if (ctx?.profileExists) {
      for (const id of ids) {
        if (!ctx.profileExists(id)) {
          issues.push(
            makeIssue('TEMPLATE_PROFILE_REF_INVALID', `档案引用 ${id} 不存在`, {
              field: 'field_policies',
            }),
          )
        }
      }
    }
  }

  if (policies.safety_info === 'prefill') {
    if (!template.safety_info_template_id) {
      issues.push(
        makeIssue('TEMPLATE_PROFILE_REF_INVALID', 'safety_info=prefill 需要 safety_info_template_id', {
          field: 'safety_info_template_id',
        }),
      )
    } else if (
      ctx?.safetyInfoTemplateExists &&
      !ctx.safetyInfoTemplateExists(template.safety_info_template_id)
    ) {
      issues.push(
        makeIssue('TEMPLATE_PROFILE_REF_INVALID', '安全信息模板不存在', {
          field: 'safety_info_template_id',
        }),
      )
    }
  }

  return issues
}

function checkCategoryDefaults(
  categoryDefaults: Record<string, Record<string, unknown>>,
  ctx?: TemplateValidationContext,
): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  for (const [categoryId, values] of Object.entries(categoryDefaults)) {
    if (values === null || typeof values !== 'object' || Array.isArray(values)) {
      issues.push(
        makeIssue('INPUT_INVALID', `category_defaults.${categoryId} 必须为对象`, {
          field: `category_defaults.${categoryId}`,
        }),
      )
      continue
    }
    if (ctx?.categoryExists && !ctx.categoryExists(categoryId)) {
      issues.push(
        makeIssue('CATEGORY_PARAM_UNKNOWN', `类目 ${categoryId} 不存在`, {
          field: `category_defaults.${categoryId}`,
        }),
      )
      continue
    }
    const defs = ctx?.defsByCategory?.[categoryId]
    if (!defs) continue
    const defsById = new Map(defs.map((def) => [def.param_id, def]))
    for (const [paramId, value] of Object.entries(values)) {
      const def = defsById.get(paramId)
      if (!def) {
        issues.push(
          makeIssue('CATEGORY_PARAM_UNKNOWN', `类目参数 ${paramId} 不存在`, {
            field: `category_defaults.${categoryId}.${paramId}`,
          }),
        )
        continue
      }
      issues.push(...validateCategoryParamValue(def, value as CategoryParamValue).issues)
    }
  }

  return issues
}

/** 不传 `ctx` 时只做结构/策略校验，跳过引用存在性；使用确定性规则，不做 I/O。 */
export function validateTemplate(
  template: ProductTemplate,
  ctx?: TemplateValidationContext,
): ValidationResult {
  const issues: ValidationIssue[] = []

  if (!Number.isInteger(template.priority) || template.priority < 0) {
    issues.push(makeIssue('TEMPLATE_PRIORITY_INVALID', 'priority 必须为非负整数', { field: 'priority' }))
  }

  issues.push(...checkDefaults(template.defaults))
  issues.push(...checkPolicies(template.field_policies))
  issues.push(
    ...checkCategoryDefaults(
      template.category_defaults as Record<string, Record<string, unknown>>,
      ctx,
    ),
  )
  issues.push(...checkReferences(template, ctx))

  return toResult(issues)
}

const TYPE_WEIGHT: Record<ProductTemplate['template_type'], number> = {
  manufacturer: 3,
  category: 2,
  global: 1,
}

export function resolveTemplateOrder(templates: ProductTemplate[]): ProductTemplate[] {
  return [...templates].sort((a, b) => {
    const weight = TYPE_WEIGHT[b.template_type] - TYPE_WEIGHT[a.template_type]
    if (weight !== 0) return weight
    if (b.priority !== a.priority) return b.priority - a.priority
    return a.created_at.localeCompare(b.created_at)
  })
}

export function validateTemplateMatch(
  template: ProductTemplate,
  product: Product,
): ValidationResult {
  const rules = template.match_rules
  const groups: boolean[] = []

  if (rules.category_ids?.length) groups.push(rules.category_ids.includes(product.category_id ?? ''))
  if (rules.brand?.length) groups.push(rules.brand.includes(product.brand))
  if (rules.sygnatura_prefixes?.length) {
    groups.push(rules.sygnatura_prefixes.some((prefix) => product.sygnatura.startsWith(prefix)))
  }
  if (rules.name_keywords?.length) {
    groups.push(rules.name_keywords.some((keyword) => product.name.includes(keyword)))
  }

  if (groups.every(Boolean)) return toResult([])
  return toResult([makeIssue('INPUT_INVALID', '商品不匹配模板匹配规则', { field: 'match_rules' })])
}

export interface TemplateApplyResult {
  patches: FieldPatch[]
  issues: ValidationIssue[]
}

/** 只产出 patch，不写库；`device_id`/`changed_at` 由调用方在写入时补齐。 */
export function validateTemplateApply(
  template: ProductTemplate,
  product: Product,
  options: { overwrite_existing: boolean },
): TemplateApplyResult {
  const patches: FieldPatch[] = []
  const issues: ValidationIssue[] = []
  const current = product as unknown as Record<string, unknown>

  const pushPatch = (field: string, value: unknown): void => {
    patches.push({
      entity_type: 'product',
      entity_id: product.product_id,
      field,
      base_value: current[field],
      new_value: value,
      device_id: '',
      seq: null,
      source: 'desktop',
      changed_at: '',
    })
  }

  for (const [field, value] of Object.entries(template.defaults)) {
    if (field === 'sygnatura_prefix' || field === 'sygnatura_digits') continue
    const policy = template.field_policies[field]
    if (!policy || policy === 'empty' || policy === 'must_fill') continue
    if (policy === 'prefix_auto' || policy === 'profile_ref' || policy === 'prefill') continue
    if (!isEmptyValue(current[field]) && !options.overwrite_existing) continue
    pushPatch(field, value)
  }

  for (const field of ['manufacturer_profile_id', 'responsible_person_profile_id'] as const) {
    if (template.field_policies[field] !== 'profile_ref') continue
    const value = template[field]
    if (value === null) {
      issues.push(
        makeIssue('TEMPLATE_PROFILE_REF_INVALID', `${field} 策略为 profile_ref 但模板未配置档案`, {
          field,
        }),
      )
      continue
    }
    if (!isEmptyValue(current[field]) && !options.overwrite_existing) continue
    pushPatch(field, value)
  }

  return { patches, issues }
}

export function nextTemplateVersion(prev: number): number {
  return prev + 1
}
