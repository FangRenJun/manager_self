import type {
  CategoryParamDef,
  CategoryParamValue,
  CategoryParams,
  ValidationIssue,
  ValidationResult,
} from '../types'
import { isEmptyValue, makeIssue, toResult } from './issue'

function typeInvalid(def: CategoryParamDef, value: unknown): ValidationIssue {
  return makeIssue(
    'CATEGORY_PARAM_TYPE_INVALID',
    `类目参数 ${def.param_id} 类型应为 ${def.value_type}`,
    { field: `category_params.${def.param_id}`, context: { value } },
  )
}

export function validateCategoryParamValue(
  def: CategoryParamDef,
  value: CategoryParamValue,
): ValidationResult {
  const issues: ValidationIssue[] = []
  const field = `category_params.${def.param_id}`
  const allowed = def.allowed_values ?? []

  if (isEmptyValue(value)) {
    if (def.required) {
      issues.push(makeIssue('CATEGORY_PARAM_REQUIRED_MISSING', `类目参数 ${def.param_id} 必填`, { field }))
    }
    return toResult(issues)
  }

  switch (def.value_type) {
    case 'string':
      if (typeof value !== 'string') issues.push(typeInvalid(def, value))
      break
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) issues.push(typeInvalid(def, value))
      break
    case 'boolean':
      if (typeof value !== 'boolean') issues.push(typeInvalid(def, value))
      break
    case 'enum':
      if (typeof value !== 'string' || Array.isArray(value)) {
        issues.push(typeInvalid(def, value))
      } else if (!allowed.includes(value)) {
        issues.push(makeIssue('CATEGORY_PARAM_VALUE_NOT_ALLOWED', `${value} 不在允许值内`, { field }))
      }
      break
    case 'multi_enum': {
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
        issues.push(typeInvalid(def, value))
        break
      }
      if (new Set(value).size !== value.length) {
        issues.push(makeIssue('CATEGORY_PARAM_MULTI_DUPLICATE', 'multi_enum 值不得重复', { field }))
      }
      const notAllowed = value.filter((item) => !allowed.includes(item))
      if (notAllowed.length > 0) {
        issues.push(
          makeIssue('CATEGORY_PARAM_VALUE_NOT_ALLOWED', `不允许的值：${notAllowed.join(', ')}`, {
            field,
          }),
        )
      }
      break
    }
  }

  return toResult(issues)
}

export function validateCategoryParams(
  params: CategoryParams,
  defs: CategoryParamDef[],
  stage: 'draft' | 'ready' | 'export',
): ValidationResult {
  const issues: ValidationIssue[] = []
  const known = new Set(defs.map((def) => def.param_id))

  for (const key of Object.keys(params)) {
    if (!known.has(key)) {
      issues.push(
        makeIssue('CATEGORY_PARAM_UNKNOWN', `类目参数 ${key} 不属于当前类目`, {
          field: `category_params.${key}`,
        }),
      )
    }
  }

  for (const def of defs) {
    const value = params[def.param_id]
    if (isEmptyValue(value)) {
      if (def.required) {
        issues.push(
          makeIssue('CATEGORY_PARAM_REQUIRED_MISSING', `类目参数 ${def.param_id} 必填`, {
            field: `category_params.${def.param_id}`,
            severity: stage === 'draft' ? 'warning' : 'error',
          }),
        )
      }
      continue
    }
    issues.push(...validateCategoryParamValue(def, value).issues)
  }

  return toResult(issues)
}

/** 切换类目：只校验 `nextDefs` 覆盖不到的旧参数键。 */
export function checkCategoryChange(
  nextCategoryId: string,
  prevCategoryId: string,
  params: CategoryParams,
  nextDefs: CategoryParamDef[],
): ValidationResult {
  if (nextCategoryId === prevCategoryId) return toResult([])
  const known = new Set(nextDefs.map((def) => def.param_id))
  const issues = Object.keys(params)
    .filter((key) => !known.has(key))
    .map((key) =>
      makeIssue('CATEGORY_CHANGED_PARAMS_STALE', `参数 ${key} 不属于新类目 ${nextCategoryId}`, {
        field: `category_params.${key}`,
      }),
    )
  return toResult(issues)
}
