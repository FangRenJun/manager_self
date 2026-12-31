import type { ChangeEntityType } from '../enums'

/** 跨设备同步的实体类型：档案/模板是引用数据，只随离线包整体导入，不进字段级合并。 */
export type SyncedEntityType = Extract<ChangeEntityType, 'product' | 'asset'>

export type SyncValueKind = 'plain' | 'price' | 'json' | 'bool' | 'int'

export interface SyncFieldSpec {
  /** 数据库列名；`price` 领域值是 PLN，列为 `price_minor` 整数格罗希。 */
  column: string
  kind: SyncValueKind
}

/**
 * 可同步字段白名单（桌面与移动端共用同一份）。
 *
 * 不在表内的字段一律不跨设备写：`file_path`（各机路径不同）、`sygnatura_manual_override`
 * （本机意图标记）、`entity_field_snapshots` 类快照字段（按 peer 维护，不是数据本身）。
 */
export const SYNC_FIELD_SPECS: Record<SyncedEntityType, Record<string, SyncFieldSpec>> = {
  product: {
    name: { column: 'name', kind: 'plain' },
    category_id: { column: 'category_id', kind: 'plain' },
    category_path: { column: 'category_path', kind: 'plain' },
    offer_product_mode: { column: 'offer_product_mode', kind: 'plain' },
    gtin: { column: 'gtin', kind: 'plain' },
    brand: { column: 'brand', kind: 'plain' },
    condition: { column: 'condition', kind: 'plain' },
    manufacturer_code: { column: 'manufacturer_code', kind: 'plain' },
    package_condition: { column: 'package_condition', kind: 'plain' },
    price: { column: 'price_minor', kind: 'price' },
    stock: { column: 'stock', kind: 'int' },
    description: { column: 'description', kind: 'plain' },
    description_language: { column: 'description_language', kind: 'plain' },
    safety_info: { column: 'safety_info', kind: 'plain' },
    /**
     * 安全信息人工确认状态。00 硬约束 9 只禁止「创建/更新入参」与「模板」置位，
     * 不禁止同步与离线包搬运——它记录的是**对端**人工确认动作的结果，
     * 否则移动端拿不到真值，而移动端没有确认动作（02 §3.3），导出硬门永远过不去。
     */
    safety_info_confirmed: { column: 'safety_info_confirmed', kind: 'bool' },
    manufacturer_profile_id: { column: 'manufacturer_profile_id', kind: 'plain' },
    responsible_person_profile_id: { column: 'responsible_person_profile_id', kind: 'plain' },
    category_params: { column: 'category_params', kind: 'json' },
    listing_settings: { column: 'listing_settings', kind: 'json' },
    product_status: { column: 'product_status', kind: 'plain' },
    deleted_at: { column: 'deleted_at', kind: 'plain' },
  },
  asset: {
    url: { column: 'url', kind: 'plain' },
    checksum: { column: 'checksum', kind: 'plain' },
    size: { column: 'size', kind: 'int' },
    sort_order: { column: 'sort_order', kind: 'int' },
    is_thumbnail: { column: 'is_thumbnail', kind: 'bool' },
    is_ai_generated: { column: 'is_ai_generated', kind: 'bool' },
    needs_ai_watermark: { column: 'needs_ai_watermark', kind: 'bool' },
    deleted_at: { column: 'deleted_at', kind: 'plain' },
  },
}

export const SYNC_TABLES: Record<SyncedEntityType, { table: string; idColumn: string }> = {
  product: { table: 'products', idColumn: 'product_id' },
  asset: { table: 'assets', idColumn: 'asset_id' },
}

export function isSyncedEntityType(entityType: ChangeEntityType): entityType is SyncedEntityType {
  return entityType === 'product' || entityType === 'asset'
}

export function hasSyncField(entityType: SyncedEntityType, field: string): boolean {
  return field in SYNC_FIELD_SPECS[entityType]
}

export function syncFieldSpec(entityType: SyncedEntityType, field: string): SyncFieldSpec | undefined {
  return SYNC_FIELD_SPECS[entityType][field]
}

/** 可同步字段名（含 `deleted_at`），离线包导入按此白名单逐字段比对。 */
export function syncFieldNames(entityType: SyncedEntityType): string[] {
  return Object.keys(SYNC_FIELD_SPECS[entityType])
}

/** 字段名在 product/asset 两表内的 kind；两表同名同 kind（仅 `deleted_at` 重名），故可直接按名查。 */
export function syncFieldKind(field: string): SyncValueKind | null {
  for (const entityType of ['product', 'asset'] as SyncedEntityType[]) {
    const spec = SYNC_FIELD_SPECS[entityType][field]
    if (spec) return spec.kind
  }
  return null
}

/** `multi_enum` 数组按集合语义：对象内数组递归排序，避免顺序差异造成假冲突。 */
export function canonicalizeSyncValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value
      .map(canonicalizeSyncValue)
      .map((item) => JSON.stringify(item))
      .sort()
      .map((item) => JSON.parse(item) as unknown)
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
    return Object.fromEntries(entries.map(([key, item]) => [key, canonicalizeSyncValue(item)]))
  }
  return value
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** 列值 → 领域值（`price` 转 PLN、JSON 列解析、布尔列转 boolean），供合并比较使用。 */
export function decodeSyncValue(kind: SyncValueKind, raw: unknown): unknown {
  switch (kind) {
    case 'price':
      return raw === null || raw === undefined ? null : Number(raw) / 100
    case 'json':
      return parseJson(raw)
    case 'bool':
      return Number(raw) === 1
    case 'int':
      return raw === null || raw === undefined ? null : Number(raw)
    default:
      return (raw as unknown) ?? null
  }
}

/** 领域值 → 列值。 */
export function encodeSyncValue(kind: SyncValueKind, value: unknown): unknown {
  if (value === undefined) return null
  switch (kind) {
    case 'price':
      return value === null ? null : Math.round(Number(value) * 100)
    case 'json':
      return value === null ? null : JSON.stringify(value)
    case 'bool':
      return value === true ? 1 : 0
    case 'int':
      return value === null ? null : Math.round(Number(value))
    default:
      return value
  }
}

/**
 * 离线包内是领域值（`price` 为 PLN、JSON 列为对象、布尔为 boolean），
 * 统一成合并层可比的形态；kind 直接取自白名单，不再单列字段名清单。
 */
export function packFieldValue(field: string, raw: unknown): unknown {
  switch (syncFieldKind(field)) {
    case 'json':
      return canonicalizeSyncValue(raw ?? null)
    case 'bool':
      return raw === true || Number(raw) === 1
    case 'int':
      return raw === null || raw === undefined ? null : Number(raw)
    default:
      return raw ?? null
  }
}

/** 变更日志里的 `price` 一律写 `price_minor` 整数（与 5B 同口径）。 */
export function logFieldValue(field: string, value: unknown): unknown {
  if (field === 'price') return value === null ? null : Math.round(Number(value) * 100)
  return value
}
