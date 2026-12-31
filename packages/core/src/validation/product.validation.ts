import {
  GTIN_ALLOWED_LENGTHS,
  MAX_MANUFACTURER_CODE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_SYGNATURA_LENGTH,
} from '../constants'
import { productCreateInputSchema } from '../schemas'
import type {
  Product,
  ProductCreateInput,
  ProductValidationContext,
  ValidationIssue,
  ValidationResult,
} from '../types'
import { validateCategoryParams } from './category-param.validation'
import { isEmptyValue, makeIssue, toResult } from './issue'
import { validatePrice } from './price'

export type CreateDefaults = Omit<
  Product,
  | 'product_id'
  | 'sygnatura'
  | 'sygnatura_manual_override'
  | 'created_at'
  | 'updated_at'
  | 'product_status'
> & { deleted_at: null }

function gtinChecksumValid(gtin: string): boolean {
  const digits = [...gtin].map((char) => Number(char))
  const check = digits.pop()
  if (check === undefined) return false
  const sum = digits
    .reverse()
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

function issueCodeForZod(path: string, zodCode: string): ValidationIssue['code'] {
  if (path === 'name') return zodCode === 'too_big' ? 'NAME_TOO_LONG' : 'INPUT_INVALID'
  if (path === 'gtin') return 'GTIN_INVALID'
  if (path === 'price') return 'PRICE_INVALID'
  if (path === 'manufacturer_code') return 'MANUFACTURER_CODE_TOO_LONG'
  if ((path === 'name' || path === 'category_id') && zodCode === 'invalid_type') return 'REQUIRED_MISSING'
  return 'INPUT_INVALID'
}

export function validateProductCreateInput(input: unknown): ValidationResult {
  const parsed = productCreateInputSchema.safeParse(input)
  if (parsed.success) return { ok: true, issues: [] }
  const issues: ValidationIssue[] = parsed.error.issues.map((issue) => {
    const path = issue.path.join('.')
    return makeIssue(issueCodeForZod(path, issue.code), issue.message, {
      field: path || undefined,
    })
  })
  return toResult(issues)
}

export function applyCreateDefaults(input: ProductCreateInput): CreateDefaults {
  return {
    name: input.name,
    category_id: input.category_id ?? null,
    category_path: input.category_path ?? null,
    offer_product_mode: input.offer_product_mode ?? 'single',
    gtin: input.gtin ?? null,
    brand: input.brand ?? 'bez marki',
    condition: input.condition ?? 'new',
    manufacturer_code: input.manufacturer_code ?? null,
    package_condition: input.package_condition ?? null,
    price: input.price ?? null,
    stock: input.stock ?? 0,
    description: input.description ?? null,
    description_language: input.description_language ?? 'polski',
    safety_info: input.safety_info ?? null,
    safety_info_confirmed: false,
    manufacturer_profile_id: input.manufacturer_profile_id ?? null,
    manufacturer_snapshot: null,
    responsible_person_profile_id: input.responsible_person_profile_id ?? null,
    responsible_person_snapshot: null,
    category_params: input.category_params ?? {},
    listing_settings: input.listing_settings ?? null,
    deleted_at: null,
  }
}

export function validateProduct(
  product: Partial<Product>,
  ctx: ProductValidationContext,
): ValidationResult {
  const issues: ValidationIssue[] = []
  const stage = ctx.stage
  const requiredStages = stage !== 'draft'

  if (isEmptyValue(product.name)) {
    issues.push(makeIssue('REQUIRED_MISSING', '标题必填', { field: 'name' }))
  } else if ((product.name ?? '').length > MAX_NAME_LENGTH && stage !== 'export') {
    // 标题长度只在录入侧（draft/ready）拦截；导出侧不再重复校验（DB 另有 CHECK 兜底）。
    issues.push(makeIssue('NAME_TOO_LONG', `标题最多 ${MAX_NAME_LENGTH} 字符`, { field: 'name' }))
  }

  if (isEmptyValue(product.sygnatura)) {
    issues.push(makeIssue('REQUIRED_MISSING', '内部标识必填', { field: 'sygnatura' }))
  } else {
    const sygnatura = product.sygnatura as string
    if (sygnatura.length > MAX_SYGNATURA_LENGTH) {
      issues.push(
        makeIssue('SYGNATURA_TOO_LONG', `内部标识最多 ${MAX_SYGNATURA_LENGTH} 字符`, {
          field: 'sygnatura',
        }),
      )
    }
    if (ctx.existingSygnaturas?.includes(sygnatura)) {
      issues.push(makeIssue('SYGNATURA_DUPLICATE', `内部标识 ${sygnatura} 已存在`, { field: 'sygnatura' }))
    }
  }

  if (!isEmptyValue(product.gtin)) {
    const gtin = product.gtin as string
    const lengthOk = /^\d+$/.test(gtin) && (GTIN_ALLOWED_LENGTHS as readonly number[]).includes(gtin.length)
    if (!lengthOk) {
      issues.push(makeIssue('GTIN_INVALID', 'GTIN 必须为 8/12/13/14 位数字', { field: 'gtin' }))
    } else if (!gtinChecksumValid(gtin)) {
      issues.push(
        makeIssue('GTIN_CHECKSUM_INVALID', 'GTIN 校验位不符（仅警告）', {
          field: 'gtin',
          severity: 'warning',
        }),
      )
    }
  } else if (requiredStages) {
    issues.push(makeIssue('REQUIRED_MISSING', 'ready/导出前必须填写 GTIN', { field: 'gtin' }))
  }

  if (product.price === null || product.price === undefined) {
    if (requiredStages) {
      issues.push(makeIssue('PRICE_INVALID', 'ready/导出前必须填写价格', { field: 'price' }))
    }
  } else {
    issues.push(...validatePrice(product.price).issues)
  }

  if (!isEmptyValue(product.manufacturer_code)) {
    if ((product.manufacturer_code as string).length > MAX_MANUFACTURER_CODE_LENGTH) {
      issues.push(
        makeIssue(
          'MANUFACTURER_CODE_TOO_LONG',
          `制造商代码最多 ${MAX_MANUFACTURER_CODE_LENGTH} 字符`,
          { field: 'manufacturer_code' },
        ),
      )
    }
  }

  if (isEmptyValue(product.category_path)) {
    if (stage === 'ready') {
      issues.push(
        makeIssue('REQUIRED_MISSING', 'ready 前建议补齐类目路径', {
          field: 'category_path',
          severity: 'warning',
        }),
      )
    } else if (stage === 'export') {
      issues.push(makeIssue('REQUIRED_MISSING', '导出前必须补齐类目路径', { field: 'category_path' }))
    }
  }

  if (requiredStages) {
    for (const field of ['manufacturer_profile_id', 'responsible_person_profile_id'] as const) {
      const value = product[field]
      if (isEmptyValue(value)) {
        issues.push(makeIssue('PROFILE_MISSING', `${field} 必填`, { field }))
      } else if (ctx.profileExists && !ctx.profileExists(value as string)) {
        issues.push(makeIssue('PROFILE_MISSING', `${field} 引用不存在`, { field }))
      }
    }

    if (isEmptyValue(product.safety_info)) {
      issues.push(makeIssue('SAFETY_INFO_MISSING', 'ready/导出前必须填写安全信息', { field: 'safety_info' }))
    }
    if (product.safety_info_confirmed !== true) {
      issues.push(
        makeIssue('SAFETY_NOT_CONFIRMED', '安全信息必须人工确认', {
          field: 'safety_info_confirmed',
        }),
      )
    }
  }

  if (stage === 'export' && product.deleted_at) {
    issues.push(makeIssue('ENTITY_DELETED', '已删除商品不得导出', { field: 'deleted_at' }))
  }

  const defs = product.category_id ? ctx.defsByCategory?.[product.category_id] : undefined
  if (defs) {
    issues.push(...validateCategoryParams(product.category_params ?? {}, defs, stage).issues)
  }

  return toResult(issues)
}

export function validateProductForReady(
  product: Product,
  ctx: ProductValidationContext,
): ValidationResult {
  return validateProduct(product, { ...ctx, stage: 'ready' })
}
