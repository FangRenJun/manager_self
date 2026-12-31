import type { DatabaseSync } from 'node:sqlite'

import {
  DEFAULT_SYGNATURA_DIGITS,
  allocateSygnatura,
  applyCreateDefaults,
  assertTransition,
  buildEntityCreateLog,
  priceToMinor,
  validateProduct,
  validateProductCreateInput,
  validateProductForReady,
} from '@allegro/core'
import type {
  CodeCounter,
  Product,
  ProductCreateInput,
  ProductStatus,
  SygnaturaTransactionPort,
  ValidationIssue,
  ValidationResult,
} from '@allegro/core'

import { ServiceError } from './errors'
import { insertChangeLog, logFieldChange, nextSeq } from './logService'
import { getProductDetail } from './productService'
import { mapProductRow } from './types'

/** 价格日志统一用 `price_minor` 整数（PLN 只在 UI 与领域层出现）。 */
function minorOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null
  return priceToMinor(Number(value))
}

const GLOBAL_COUNTER_KEY: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'> = {
  template_id: '',
  scope: 'global',
  scope_ref_id: '',
  prefix: '',
}

/** 允许通过 update 修改的字段（`safety_info_confirmed`/`product_status` 等系统字段不在内）。 */
const UPDATABLE_FIELDS = [
  'sygnatura',
  'name',
  'category_id',
  'category_path',
  'offer_product_mode',
  'gtin',
  'brand',
  'condition',
  'manufacturer_code',
  'package_condition',
  'price',
  'stock',
  'description',
  'description_language',
  'safety_info',
  'manufacturer_profile_id',
  'responsible_person_profile_id',
  'category_params',
  'listing_settings',
] as const

export type ProductUpdatePatch = Partial<Pick<Product, (typeof UPDATABLE_FIELDS)[number]>>

export function createSygnaturaPort(db: DatabaseSync): SygnaturaTransactionPort {
  return {
    async readCounter(key) {
      const row = db
        .prepare(
          `SELECT current_seq, digits FROM code_counters
           WHERE template_id = ? AND scope = ? AND scope_ref_id = ? AND prefix = ?`,
        )
        .get(key.template_id, key.scope, key.scope_ref_id, key.prefix) as
        | { current_seq: number; digits: number }
        | undefined
      return row ? { current_seq: Number(row.current_seq), digits: Number(row.digits) } : { current_seq: 0, digits: DEFAULT_SYGNATURA_DIGITS }
    },
    async writeCounter(key, seq, options) {
      const digits = options?.digits
      if (digits !== undefined && (!Number.isInteger(digits) || digits < 1 || digits > 10)) {
        throw new RangeError(`SYGNATURA_DIGITS_INVALID: ${String(digits)}`)
      }
      db.prepare(
        `INSERT INTO code_counters (template_id, scope, scope_ref_id, prefix, current_seq, digits, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (template_id, scope, scope_ref_id, prefix)
         DO UPDATE SET current_seq = excluded.current_seq, updated_at = excluded.updated_at`,
      ).run(
        key.template_id,
        key.scope,
        key.scope_ref_id,
        key.prefix,
        seq,
        digits ?? DEFAULT_SYGNATURA_DIGITS,
        new Date().toISOString(),
      )
    },
    async isSygnaturaTaken(sygnatura) {
      const row = db.prepare('SELECT 1 AS hit FROM products WHERE sygnatura = ?').get(sygnatura)
      return Boolean(row)
    },
    async withTransaction(fn) {
      db.exec('BEGIN')
      try {
        const result = await fn()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}

export interface CreateProductOptions {
  /** 选中模板时按 `01` §6.4 走 `template` 计数器（前缀/位数取自模板 `defaults`）。 */
  templateId?: string | null
  /** 变更日志来源；CSV 导入必须写 `import`。 */
  source?: 'desktop' | 'import'
}

function resolveCounterKey(
  db: DatabaseSync,
  templateId: string | null | undefined,
): { counterKey: Pick<CodeCounter, 'template_id' | 'scope' | 'scope_ref_id' | 'prefix'>; digits: number } {
  if (!templateId) return { counterKey: GLOBAL_COUNTER_KEY, digits: DEFAULT_SYGNATURA_DIGITS }
  const row = db.prepare('SELECT template_id, defaults FROM product_templates WHERE template_id = ?').get(templateId) as
    | { template_id: string; defaults: string }
    | undefined
  if (!row) throw new ServiceError('ENTITY_NOT_FOUND', `模板不存在：${templateId}`)
  let defaults: Record<string, unknown> = {}
  try {
    defaults = JSON.parse(row.defaults) as Record<string, unknown>
  } catch {
    defaults = {}
  }
  const prefix = typeof defaults.sygnatura_prefix === 'string' ? defaults.sygnatura_prefix : ''
  const rawDigits = defaults.sygnatura_digits
  const digits =
    typeof rawDigits === 'number' && Number.isInteger(rawDigits) && rawDigits >= 1 && rawDigits <= 10
      ? rawDigits
      : DEFAULT_SYGNATURA_DIGITS
  return {
    counterKey: { template_id: templateId, scope: 'template', scope_ref_id: templateId, prefix },
    digits,
  }
}

export async function createProduct(
  db: DatabaseSync,
  input: ProductCreateInput,
  deviceId: string,
  options: CreateProductOptions = {},
): Promise<{ productId: string; sygnatura: string }> {
  const validated = validateProductCreateInput(input)
  if (!validated.ok) throw new ServiceError('INPUT_INVALID', '创建入参校验失败', validated.issues)

  const defaults = applyCreateDefaults(input)
  const productId = `prod_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const { counterKey, digits } = resolveCounterKey(db, options.templateId)

  const allocated = await allocateSygnatura(createSygnaturaPort(db), {
    counterKey,
    digits,
    manualValue: input.sygnatura ?? null,
  })

  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare(
      `INSERT INTO products
        (product_id, sygnatura, sygnatura_manual_override, name, category_id, category_path, offer_product_mode,
         gtin, brand, condition, manufacturer_code, package_condition, price_minor, stock, description,
         description_language, safety_info, safety_info_confirmed, manufacturer_profile_id,
         responsible_person_profile_id, category_params, listing_settings, product_status, created_at, updated_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'draft', ?, ?, NULL)`,
    ).run(
      productId,
      allocated.sygnatura,
      allocated.sygnatura_manual_override ? 1 : 0,
      defaults.name,
      defaults.category_id,
      defaults.category_path,
      defaults.offer_product_mode,
      defaults.gtin,
      defaults.brand,
      defaults.condition,
      defaults.manufacturer_code,
      defaults.package_condition,
      defaults.price === null ? null : priceToMinor(defaults.price),
      defaults.stock,
      defaults.description,
      defaults.description_language,
      defaults.safety_info,
      defaults.manufacturer_profile_id,
      defaults.responsible_person_profile_id,
      JSON.stringify(defaults.category_params),
      defaults.listing_settings === null ? null : JSON.stringify(defaults.listing_settings),
      now,
      now,
    )

    const seq = nextSeq(db)
    insertChangeLog(db, buildEntityCreateLog({
      entity_type: 'product',
      entity_id: productId,
      sygnatura: allocated.sygnatura,
      device_id: deviceId,
      seq,
      source: options.source ?? 'desktop',
      changed_at: now,
    }))
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  return { productId, sygnatura: allocated.sygnatura }
}

function readProduct(db: DatabaseSync, productId: string): Product {
  const row = db.prepare('SELECT * FROM products WHERE product_id = ?').get(productId) as
    | Record<string, unknown>
    | undefined
  if (!row) throw new ServiceError('REQUIRED_MISSING', `商品不存在：${productId}`)
  return mapProductRow(row)
}

function assertNoForbiddenKeys(patch: Record<string, unknown>): void {
  const forbidden = ['safety_info_confirmed', 'product_status', 'created_at', 'updated_at', 'deleted_at']
  const issues: ValidationIssue[] = forbidden
    .filter((key) => key in patch)
    .map((key) => ({
      code: 'INPUT_INVALID',
      field: key,
      message: `字段 ${key} 不可通过商品更新写入`,
      severity: 'error' as const,
    }))
  if (issues.length > 0) throw new ServiceError('INPUT_INVALID', '更新入参包含系统字段（不可通过商品更新写入）', issues)
  const unknown = Object.keys(patch).filter((key) => !(UPDATABLE_FIELDS as readonly string[]).includes(key))
  if (unknown.length > 0) {
    throw new ServiceError(
      'INPUT_INVALID',
      `未知字段：${unknown.join(', ')}`,
      unknown.map((key) => ({ code: 'INPUT_INVALID', field: key, message: '未知字段', severity: 'error' as const })),
    )
  }
}

function profileExists(db: DatabaseSync, id: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 AS hit FROM manufacturer_profiles WHERE profile_id = ?').get(id) ??
      db.prepare('SELECT 1 AS hit FROM responsible_person_profiles WHERE profile_id = ?').get(id),
  )
}

function validateUpdateResult(
  db: DatabaseSync,
  next: Product,
): ValidationResult {
  const stage = next.product_status === 'draft' ? 'draft' : 'ready'
  return validateProduct(next, {
    stage,
    profileExists: (id: string) => profileExists(db, id),
  })
}

export function updateProduct(
  db: DatabaseSync,
  productId: string,
  patch: ProductUpdatePatch,
  deviceId: string,
): { updatedAt: string; issues: ValidationIssue[] } {
  assertNoForbiddenKeys(patch as Record<string, unknown>)
  const current = readProduct(db, productId)
  if (current.deleted_at !== null) throw new ServiceError('ENTITY_DELETED', '商品已删除，不能编辑')

  const next: Product = { ...current }
  const changes: Array<{ field: string; oldValue: unknown; newValue: unknown }> = []

  for (const field of Object.keys(patch) as Array<keyof ProductUpdatePatch>) {
    const value = patch[field]
    if (value === undefined) continue
    if (field === 'sygnatura') {
      const manual = String(value).trim()
      if (manual.length === 0) throw new ServiceError('INPUT_INVALID', 'sygnatura 不能为空')
      if (manual !== current.sygnatura) {
        const taken = db.prepare('SELECT 1 AS hit FROM products WHERE sygnatura = ? AND product_id <> ?').get(manual, productId)
        if (taken) throw new ServiceError('SYGNATURA_DUPLICATE', `内部标识已存在：${manual}`)
        changes.push({ field: 'sygnatura', oldValue: current.sygnatura, newValue: manual })
        changes.push({ field: 'sygnatura_manual_override', oldValue: current.sygnatura_manual_override, newValue: true })
        next.sygnatura = manual
        next.sygnatura_manual_override = true
      }
      continue
    }
    const before = (current as unknown as Record<string, unknown>)[field]
    const after = value
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      changes.push({ field, oldValue: before, newValue: after })
      ;(next as unknown as Record<string, unknown>)[field] = after
    }
  }

  const validated = validateUpdateResult(db, next)
  if (!validated.ok) throw new ServiceError('INPUT_INVALID', '商品校验失败', validated.issues)

  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare(
      `UPDATE products SET
        sygnatura = ?, sygnatura_manual_override = ?, name = ?, category_id = ?, category_path = ?,
        offer_product_mode = ?, gtin = ?, brand = ?, condition = ?, manufacturer_code = ?, package_condition = ?,
        price_minor = ?, stock = ?, description = ?, description_language = ?, safety_info = ?,
        manufacturer_profile_id = ?, responsible_person_profile_id = ?, category_params = ?,
        listing_settings = ?, updated_at = ?
       WHERE product_id = ?`,
    ).run(
      next.sygnatura,
      next.sygnatura_manual_override ? 1 : 0,
      next.name,
      next.category_id,
      next.category_path,
      next.offer_product_mode,
      next.gtin,
      next.brand,
      next.condition,
      next.manufacturer_code,
      next.package_condition,
      next.price === null ? null : priceToMinor(next.price),
      next.stock,
      next.description,
      next.description_language,
      next.safety_info,
      next.manufacturer_profile_id,
      next.responsible_person_profile_id,
      JSON.stringify(next.category_params),
      next.listing_settings === null ? null : JSON.stringify(next.listing_settings),
      now,
      productId,
    )
    for (const change of changes) {
      // `price` 日志按 `price_minor` 整数落库（02 §8.2），同步端才能跨设备直接比较
      const oldValue = change.field === 'price' ? minorOrNull(change.oldValue) : change.oldValue
      const newValue = change.field === 'price' ? minorOrNull(change.newValue) : change.newValue
      logFieldChange(db, {
        entity_type: 'product',
        entity_id: productId,
        field: change.field,
        action: 'update',
        old_value: oldValue,
        new_value: newValue,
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

  return { updatedAt: now, issues: validated.issues }
}

export function setStatus(
  db: DatabaseSync,
  productId: string,
  to: ProductStatus,
  deviceId: string,
): ValidationResult {
  const product = readProduct(db, productId)
  const transition = assertTransition(product.product_status, to, product)
  if (!transition.ok) {
    const first = transition.issues[0]
    throw new ServiceError(first?.code ?? 'STATUS_TRANSITION_INVALID', first?.message ?? '状态迁移不允许', transition.issues)
  }

  if (to === 'ready') {
    const readyCheck = validateProductForReady(product, {
      stage: 'ready',
      profileExists: (id: string) => profileExists(db, id),
    })
    if (!readyCheck.ok) throw new ServiceError('VALIDATION_FAILED', '进入 ready 前校验失败', readyCheck.issues)
  }

  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE products SET product_status = ?, updated_at = ? WHERE product_id = ?').run(to, now, productId)
    logFieldChange(db, {
      entity_type: 'product',
      entity_id: productId,
      field: 'product_status',
      action: 'update',
      old_value: product.product_status,
      new_value: to,
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return { ok: true, issues: [] }
}

export function softDeleteProduct(db: DatabaseSync, productId: string, deviceId: string): void {
  const product = readProduct(db, productId)
  if (product.deleted_at !== null) throw new ServiceError('ENTITY_DELETED', '商品已删除')
  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE products SET deleted_at = ?, updated_at = ? WHERE product_id = ?').run(now, now, productId)
    logFieldChange(db, {
      entity_type: 'product',
      entity_id: productId,
      field: 'deleted_at',
      action: 'delete',
      old_value: null,
      new_value: now,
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

export function restoreProduct(db: DatabaseSync, productId: string, deviceId: string): void {
  const product = readProduct(db, productId)
  if (product.deleted_at === null) return
  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE products SET deleted_at = NULL, updated_at = ? WHERE product_id = ?').run(now, productId)
    logFieldChange(db, {
      entity_type: 'product',
      entity_id: productId,
      field: 'deleted_at',
      action: 'update',
      old_value: product.deleted_at,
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

export function confirmSafetyInfo(db: DatabaseSync, productId: string, deviceId: string): void {
  const product = readProduct(db, productId)
  if (product.safety_info_confirmed) return
  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE products SET safety_info_confirmed = 1, updated_at = ? WHERE product_id = ?').run(now, productId)
    logFieldChange(db, {
      entity_type: 'product',
      entity_id: productId,
      field: 'safety_info_confirmed',
      action: 'update',
      old_value: false,
      new_value: true,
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

export function getDetailAfterWrite(db: DatabaseSync, productId: string) {
  return getProductDetail(db, productId)
}
