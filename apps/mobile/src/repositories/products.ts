import {
  DEFAULT_SYGNATURA_DIGITS,
  allocateSygnatura,
  applyCreateDefaults,
  assertTransition,
  priceToMinor,
  validateProduct,
  validateProductCreateInput,
  validateProductForReady,
} from '@allegro/core/web'
import type {
  Asset,
  ChangeLog,
  Product,
  ProductCreateInput,
  SygnaturaTransactionPort,
  ValidationIssue,
} from '@allegro/core/web'

import { newProductId } from '../db/ids'
import { mapAssetRow, mapProductRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'
import { listRecentChanges, logFieldChange } from './changeLog'

/** 快速编辑允许改的字段（移动端不做模板/档案/类目参数编辑）。 */
export const QUICK_EDIT_FIELDS = [
  'name',
  'price',
  'stock',
  'description',
  'gtin',
  'brand',
  'condition',
  'safety_info',
] as const
export type QuickEditField = (typeof QUICK_EDIT_FIELDS)[number]

const COLUMN_BY_FIELD: Record<QuickEditField, string> = {
  name: 'name',
  price: 'price_minor',
  stock: 'stock',
  description: 'description',
  gtin: 'gtin',
  brand: 'brand',
  condition: 'condition',
  safety_info: 'safety_info',
}

export class MobileInputError extends Error {
  readonly code = 'INPUT_INVALID'
  readonly issues: ValidationIssue[]

  constructor(message: string, issues: ValidationIssue[] = []) {
    super(message)
    this.name = 'MobileInputError'
    this.issues = issues
  }
}

export interface ProductListItem {
  product_id: string
  sygnatura: string
  name: string
  brand: string
  category_path: string | null
  product_status: Product['product_status']
  price: number | null
  stock: number
  updated_at: string
}

export interface ProductListFilter {
  query?: string
  status?: Product['product_status'] | null
  /** 多状态筛选（如离线包口径 ready+exported）；与 `status` 同时给定时取交集。 */
  statuses?: readonly Product['product_status'][]
  limit?: number
}

export interface ProductDetail {
  product: Product
  assets: Asset[]
  changeLogs: ChangeLog[]
}

export async function listProducts(db: MobileDb, filter: ProductListFilter = {}): Promise<ProductListItem[]> {
  const conditions = ['deleted_at IS NULL']
  const params: unknown[] = []
  const query = filter.query?.trim() ?? ''
  if (query.length > 0) {
    conditions.push('(name LIKE ? OR sygnatura LIKE ? OR brand LIKE ?)')
    params.push(`%${query}%`, `%${query}%`, `%${query}%`)
  }
  if (filter.status) {
    conditions.push('product_status = ?')
    params.push(filter.status)
  }
  if (filter.statuses && filter.statuses.length > 0) {
    conditions.push(`product_status IN (${filter.statuses.map(() => '?').join(', ')})`)
    params.push(...filter.statuses)
  }
  params.push(filter.limit ?? 200)

  const rows = await db.query(
    `SELECT product_id, sygnatura, name, brand, category_path, product_status, price_minor, stock, updated_at
     FROM products WHERE ${conditions.join(' AND ')}
     ORDER BY updated_at DESC LIMIT ?`,
    params,
  )

  return rows.map((row) => ({
    product_id: String(row.product_id),
    sygnatura: String(row.sygnatura),
    name: String(row.name),
    brand: String(row.brand),
    category_path: (row.category_path as string | null) ?? null,
    product_status: row.product_status as Product['product_status'],
    price: row.price_minor === null || row.price_minor === undefined ? null : Number(row.price_minor) / 100,
    stock: Number(row.stock),
    updated_at: String(row.updated_at),
  }))
}

export async function getProductDetail(db: MobileDb, productId: string): Promise<ProductDetail | null> {
  const rows = await db.query('SELECT * FROM products WHERE product_id = ?', [productId])
  const row = rows[0]
  if (!row) return null

  const assetRows = await db.query(
    'SELECT * FROM assets WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort_order',
    [productId],
  )
  return {
    product: mapProductRow(row),
    assets: assetRows.map(mapAssetRow),
    changeLogs: await listRecentChanges(db, productId),
  }
}

function encodeEditableValue(field: QuickEditField, value: unknown): unknown {
  switch (field) {
    case 'price':
      return value === null || value === undefined || value === '' ? null : priceToMinor(Number(value))
    case 'stock':
      return value === null || value === undefined || value === '' ? 0 : Math.round(Number(value))
    default: {
      if (value === null || value === undefined) return null
      const text = String(value).trim()
      return text.length === 0 ? null : text
    }
  }
}

/** 列值（`price_minor`）→ 领域值（PLN），用于比较与写日志。 */
function columnToDomain(field: QuickEditField, raw: unknown): unknown {
  if (field === 'price') return raw === null || raw === undefined ? null : Number(raw) / 100
  if (field === 'stock') return Number(raw ?? 0)
  return raw ?? null
}

/** 候选对象上的值已经是领域值（`Product.price` 为 PLN），直接归一成日志口径。 */
function domainToLog(field: QuickEditField, value: unknown): unknown {
  if (field === 'price') return value === null || value === undefined ? null : priceToMinor(Number(value))
  if (field === 'stock') return Number(value ?? 0)
  return value ?? null
}

function sameValue(field: QuickEditField, rawColumn: unknown, candidateValue: unknown): boolean {
  return JSON.stringify(columnToDomain(field, rawColumn)) === JSON.stringify(domainToLog(field, candidateValue))
}

/**
 * 快速编辑：只改白名单字段，逐字段写 `change_logs`（`source='mobile'`、`device_id=本机移动身份`），
 * `price` 日志按 `price_minor` 整数落库（02 §8.2），同步端才能直接比较。
 */
export async function updateProductFields(
  db: MobileDb,
  input: {
    productId: string
    deviceId: string
    patch: Partial<Record<QuickEditField, unknown>>
    now?: string
  },
): Promise<{ product: Product; updatedFields: QuickEditField[]; issues: ValidationIssue[] }> {
  const now = input.now ?? new Date().toISOString()
  const rows = await db.query('SELECT * FROM products WHERE product_id = ?', [input.productId])
  const row = rows[0]
  if (!row) throw new MobileInputError('商品不存在')
  if (row.deleted_at !== null && row.deleted_at !== undefined) throw new MobileInputError('商品已删除，无法编辑')

  const current = mapProductRow(row)
  const candidate: Product = { ...current }
  const entries = Object.entries(input.patch) as Array<[QuickEditField, unknown]>
  for (const [field, value] of entries) {
    if (!QUICK_EDIT_FIELDS.includes(field)) continue
    let next: unknown
    if (field === 'name') {
      next = String(value ?? '').trim()
    } else if (field === 'condition') {
      // `condition` 列 NOT NULL：留空按当前值处理，避免 UPDATE 出 NULL。
      const text = String(value ?? '').trim()
      next = text.length === 0 ? current.condition : text
    } else {
      next = lineValue(field, value)
    }
    ;(candidate as unknown as Record<string, unknown>)[field] = next
  }

  const validated = validateProduct(candidate, { stage: 'draft' })
  const blocking = validated.issues.filter((issue) => (issue.severity ?? 'error') === 'error')
  if (blocking.length > 0) throw new MobileInputError(blocking[0].message, validated.issues)

  const updatedFields: QuickEditField[] = []
  await db.transaction(async () => {
    for (const [field] of entries) {
      if (!QUICK_EDIT_FIELDS.includes(field)) continue
      const candidateValue = (candidate as unknown as Record<string, unknown>)[field]
      if (sameValue(field, row[COLUMN_BY_FIELD[field]], candidateValue)) continue
      await db.run(`UPDATE products SET ${COLUMN_BY_FIELD[field]} = ? WHERE product_id = ?`, [
        encodeEditableValue(field, candidateValue),
        input.productId,
      ])
      await logFieldChange(db, {
        entity_type: 'product',
        entity_id: input.productId,
        field,
        action: 'update',
        old_value: columnToDomain(field, row[COLUMN_BY_FIELD[field]]),
        new_value: domainToLog(field, candidateValue),
        device_id: input.deviceId,
        source: 'mobile',
        changed_at: now,
      })
      updatedFields.push(field)
    }
    if (updatedFields.length > 0) {
      await db.run('UPDATE products SET updated_at = ? WHERE product_id = ?', [now, input.productId])
    }
  })

  const refreshed = await db.query('SELECT * FROM products WHERE product_id = ?', [input.productId])
  return {
    product: mapProductRow(refreshed[0] ?? row),
    updatedFields,
    issues: validated.issues,
  }
}

function lineValue(field: QuickEditField, value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (field === 'price') return value === '' ? null : Number(value)
  if (field === 'stock') return value === '' ? 0 : Number(value)
  const text = String(value).trim()
  return text.length === 0 ? null : text
}

function sygnaturaPort(db: MobileDb): SygnaturaTransactionPort {
  return {
    // 外层 `createProduct` 已开事务，这里不再嵌套（Capacitor 不支持嵌套事务）。
    async withTransaction<T>(work: () => Promise<T>): Promise<T> {
      return work()
    },
    async readCounter(key) {
      const rows = await db.query(
        `SELECT current_seq, digits FROM code_counters
         WHERE template_id = ? AND scope = ? AND scope_ref_id = ? AND prefix = ?`,
        [key.template_id, key.scope, key.scope_ref_id, key.prefix],
      )
      const counter = rows[0]
      return {
        current_seq: Number(counter?.current_seq ?? 0),
        digits: Number(counter?.digits ?? DEFAULT_SYGNATURA_DIGITS),
      }
    },
    async writeCounter(key, seq, options) {
      await db.run(
        `INSERT INTO code_counters (template_id, scope, scope_ref_id, prefix, current_seq, digits, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (template_id, scope, scope_ref_id, prefix)
         DO UPDATE SET current_seq = excluded.current_seq, digits = excluded.digits, updated_at = excluded.updated_at`,
        [
          key.template_id,
          key.scope,
          key.scope_ref_id,
          key.prefix,
          seq,
          options?.digits ?? DEFAULT_SYGNATURA_DIGITS,
          new Date().toISOString(),
        ],
      )
    },
    async isSygnaturaTaken(sygnatura: string) {
      const rows = await db.query('SELECT 1 AS hit FROM products WHERE sygnatura = ?', [sygnatura])
      return rows.length > 0
    },
  }
}

/** 移动端新建用独立前缀 `MB`，与桌面计数器空间区分；撞号时同步走实体级冲突。 */
const MOBILE_COUNTER_KEY = { template_id: '', scope: 'global', scope_ref_id: '', prefix: 'MB' } as const

/**
 * 简化新建：只要求 `name`（其余走 `applyCreateDefaults`）；`sygnatura` 默认由 `code_counters` 自增，
 * 但入参带 `sygnatura` 时保留原值（CSV 导入必须保住外部 EXTERNAL_ID，桌面 `csvImportService` 同口径）；
 * 建库行与实体级 `__entity__` create 日志在同一事务内落库。
 */
export async function createProduct(
  db: MobileDb,
  input: { deviceId: string; input: ProductCreateInput; now?: string },
): Promise<{ productId: string; sygnatura: string }> {
  if (String(input.input.name ?? '').trim().length === 0) throw new MobileInputError('商品标题不能为空')
  const validated = validateProductCreateInput(input.input)
  if (!validated.ok) {
    throw new MobileInputError(
      validated.issues[0]?.message ?? '商品入参不合法',
      validated.issues,
    )
  }

  const now = input.now ?? new Date().toISOString()
  const defaults = applyCreateDefaults(input.input)

  return db.transaction(async () => {
    const manual = input.input.sygnatura?.trim() ?? ''
    const allocated = await allocateSygnatura(sygnaturaPort(db), {
      counterKey: MOBILE_COUNTER_KEY,
      manualValue: manual.length > 0 ? manual : null,
    })
    const productId = newProductId(Date.parse(now) || Date.now())
    const seqRows = await db.query('SELECT COALESCE(MAX(seq), 0) AS seq FROM change_logs')
    const seq = Number(seqRows[0]?.seq ?? 0) + 1

    await db.run(
      `INSERT INTO products
        (product_id, sygnatura, sygnatura_manual_override, name, category_id, category_path, offer_product_mode,
         gtin, brand, condition, manufacturer_code, package_condition, price_minor, stock, description,
         description_language, safety_info, safety_info_confirmed, manufacturer_profile_id,
         responsible_person_profile_id, category_params, listing_settings, product_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'draft', ?, ?)`,
      [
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
        JSON.stringify(defaults.category_params ?? {}),
        defaults.listing_settings === null ? null : JSON.stringify(defaults.listing_settings),
        now,
        now,
      ],
    )

    await db.run(
      `INSERT INTO change_logs
        (change_id, seq, device_id, entity_type, entity_id, field, action, old_value, new_value, source, changed_at)
       VALUES (?, ?, ?, 'product', ?, '__entity__', 'create', NULL, ?, 'mobile', ?)`,
      [
        `${input.deviceId}:${seq}`,
        seq,
        input.deviceId,
        productId,
        JSON.stringify({ sygnatura: allocated.sygnatura }),
        now,
      ],
    )

    return { productId, sygnatura: allocated.sygnatura }
  })
}

// ---------- 状态迁移 / 删除恢复 / 安全确认（与桌面 productWriteService 同口径） ----------

async function readProductRow(db: MobileDb, productId: string): Promise<Record<string, unknown>> {
  const rows = await db.query('SELECT * FROM products WHERE product_id = ?', [productId])
  const row = rows[0]
  if (!row) throw new MobileInputError(`商品不存在：${productId}`)
  return row
}

/** 预取两个档案引用是否存在（core 校验要求同步回调，移动端先把结果查成集合）。 */
async function existingProfileIds(db: MobileDb, product: Product): Promise<Set<string>> {
  const found = new Set<string>()
  const checks: Array<[string | null, string]> = [
    [product.manufacturer_profile_id, 'manufacturer_profiles'],
    [product.responsible_person_profile_id, 'responsible_person_profiles'],
  ]
  for (const [profileId, table] of checks) {
    if (!profileId) continue
    const rows = await db.query(`SELECT 1 AS hit FROM ${table} WHERE profile_id = ?`, [profileId])
    if (rows.length > 0) found.add(profileId)
  }
  return found
}

/**
 * 状态迁移：`assertTransition` 校验合法性（archived 终态、进 ready 必须已确认安全信息），
 * 进 ready 前再跑 `validateProductForReady`，阻断项直接抛错；落库与日志同事务。
 */
export async function setStatus(
  db: MobileDb,
  input: { productId: string; deviceId: string; to: Product['product_status']; now?: string },
): Promise<Product> {
  const row = await readProductRow(db, input.productId)
  const product = mapProductRow(row)
  const transition = assertTransition(product.product_status, input.to, product)
  if (!transition.ok) {
    const first = transition.issues[0]
    throw new MobileInputError(first?.message ?? '不允许的状态迁移', transition.issues)
  }
  if (input.to === 'ready') {
    const known = await existingProfileIds(db, product)
    const readyCheck = validateProductForReady(product, {
      stage: 'ready',
      profileExists: (id: string) => known.has(id),
    })
    const blocking = readyCheck.issues.filter((issue) => (issue.severity ?? 'error') === 'error')
    if (blocking.length > 0) {
      throw new MobileInputError(blocking[0].message, readyCheck.issues)
    }
  }

  const now = input.now ?? new Date().toISOString()
  await db.transaction(async () => {
    await db.run('UPDATE products SET product_status = ?, updated_at = ? WHERE product_id = ?', [
      input.to,
      now,
      input.productId,
    ])
    await logFieldChange(db, {
      entity_type: 'product',
      entity_id: input.productId,
      field: 'product_status',
      action: 'update',
      old_value: product.product_status,
      new_value: input.to,
      device_id: input.deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
  return mapProductRow(await readProductRow(db, input.productId))
}

/** 软删除：只打 `deleted_at` 墓碑并写日志（同步链路靠它对账），列表查询自动过滤。 */
export async function softDeleteProduct(
  db: MobileDb,
  input: { productId: string; deviceId: string; now?: string },
): Promise<void> {
  const row = await readProductRow(db, input.productId)
  if (row.deleted_at !== null && row.deleted_at !== undefined) throw new MobileInputError('商品已删除')
  const now = input.now ?? new Date().toISOString()
  await db.transaction(async () => {
    await db.run('UPDATE products SET deleted_at = ?, updated_at = ? WHERE product_id = ?', [
      now,
      now,
      input.productId,
    ])
    await logFieldChange(db, {
      entity_type: 'product',
      entity_id: input.productId,
      field: 'deleted_at',
      action: 'delete',
      old_value: null,
      new_value: now,
      device_id: input.deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
}

/** 恢复：清除墓碑；已恢复的商品为幂等空操作。 */
export async function restoreProduct(
  db: MobileDb,
  input: { productId: string; deviceId: string; now?: string },
): Promise<void> {
  const row = await readProductRow(db, input.productId)
  if (row.deleted_at === null || row.deleted_at === undefined) return
  const now = input.now ?? new Date().toISOString()
  await db.transaction(async () => {
    await db.run('UPDATE products SET deleted_at = NULL, updated_at = ? WHERE product_id = ?', [
      now,
      input.productId,
    ])
    await logFieldChange(db, {
      entity_type: 'product',
      entity_id: input.productId,
      field: 'deleted_at',
      action: 'update',
      old_value: row.deleted_at,
      new_value: null,
      device_id: input.deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
}

/** 安全信息人工确认：幂等；确认后才允许 draft → ready。 */
export async function confirmSafetyInfo(
  db: MobileDb,
  input: { productId: string; deviceId: string; now?: string },
): Promise<void> {
  const row = await readProductRow(db, input.productId)
  if (Number(row.safety_info_confirmed) === 1) return
  const now = input.now ?? new Date().toISOString()
  await db.transaction(async () => {
    await db.run('UPDATE products SET safety_info_confirmed = 1, updated_at = ? WHERE product_id = ?', [
      now,
      input.productId,
    ])
    await logFieldChange(db, {
      entity_type: 'product',
      entity_id: input.productId,
      field: 'safety_info_confirmed',
      action: 'update',
      old_value: false,
      new_value: true,
      device_id: input.deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
}
