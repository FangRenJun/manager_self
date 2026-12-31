import type { AllegroPackManifest, ConflictLog } from '../types'
import { sameMergeValue } from '../merge/field-merge'
import { packFieldValue, syncFieldNames } from '../sync/field-specs'
import type { SyncedEntityType } from '../sync/field-specs'
import { PackContractError, assertAssetsMatchPayload, assertPayloadWithoutChangeLogs, assetIdFromPath } from './pack-format'

/** 跳过原因；`PackImportRow.reason` 直接取这里的中文文案，UI 不再二次映射。 */
export const PACK_SKIP_REASONS = {
  INVALID_RECORD: '包内记录缺少必要标识，跳过',
  PACK_DELETED: '包内该记录已标记删除，跳过',
  LOCAL_DELETED: '本地已删除，跳过',
  DUPLICATE_SYGNATURA: 'EXTERNAL_ID 与本地另一商品重复，跳过',
  UNCHANGED: '与本地一致，无需变更',
  ASSET_NO_SOURCE: '包内无二进制且无 URL，跳过',
  ASSET_SORT_TAKEN: '排序位已被本地其它图片占用，跳过',
  ASSET_PRODUCT_MISSING: '所属商品本地不存在且本次不新建，跳过',
} as const

export type PackSkipReason = keyof typeof PACK_SKIP_REASONS

export interface PackImportIssue {
  code: string
  message: string
}

export interface PackImportRow {
  entity_type: SyncedEntityType
  entity_id: string
  /** 商品用 `sygnatura`（EXTERNAL_ID），图片用 `asset_id`。 */
  key: string
  name: string
  action: 'create' | 'update' | 'conflict' | 'skip'
  /** 有差异的字段名；`skip` 时为空。 */
  fields: string[]
  reason?: string
}

/** 包内资产记录：字段与 `PackAssetEntry` 一致，但导入侧按原样读，不做运行时解析。 */
export interface PackAssetRecord extends Record<string, unknown> {
  asset_id: string
  product_id: string
}

export interface PackFieldDiff {
  field: string
  local: unknown
  pack: unknown
  /** 本地在包导出之后又改过该字段 → 判字段级冲突而非直接采纳。 */
  diverged: boolean
}

export interface PackImportPlanEntity {
  entity_type: SyncedEntityType
  entity_id: string
  action: 'create' | 'update' | 'conflict'
  diffs: PackFieldDiff[]
  /** `create` 时用于建行与逐字段落值。 */
  pack?: Record<string, unknown>
  sygnatura?: string
  /** `file_path` 为 null 表示不需要写文件（无二进制、或本机已有同一份）。 */
  asset?: { entry: PackAssetRecord; zip_path: string | null; file_path: string | null }
}

/** 本地状态视图：由桌面（`DatabaseSync`）与移动端（`MobileDb`）各自收集后交给纯函数 planner。 */
export interface PackLocalEntity {
  entity_type: SyncedEntityType
  entity_id: string
  deleted_at: string | null
  /** 领域值，键为 `syncFieldNames()` 内的字段名（`price` 用 PLN、JSON 已解析、布尔已转 boolean）。 */
  values: Record<string, unknown>
  /** product */
  sygnatura?: string
  name?: string
  /** asset */
  product_id?: string
  file_path?: string | null
  /** `file_path` 指向的文件是否真实存在；不落二进制的端可省略。 */
  file_exists?: boolean
}

export interface PackImportLocalView {
  /** 键为 `packLocalEntityKey()`。 */
  entities: Record<string, PackLocalEntity>
  /** `sygnatura` → `product_id`，含已删除商品（与 `findProductBySygnatura` 同口径）。 */
  sygnatura_index: Record<string, string>
  /** `${product_id}:${sort_order}` → `asset_id`，仅未删除资产。 */
  asset_sort_index: Record<string, string>
  profile_ids: { manufacturer: string[]; responsible: string[]; safety_info: string[] }
  /**
   * 本机在 `manifest.created_at` 之后改过的字段，键为 `packLocalEditedKey()`。
   * 这是「采纳包内值」还是「判字段级冲突」的唯一依据。
   */
  local_edited_fields: string[]
}

export interface PackImportPlanCounts {
  create: number
  update: number
  conflict: number
  skip: number
  warnings: number
}

export interface PackImportPlan {
  file_name: string
  /** 结构性错误（缺文件、版本不支持、非 ZIP）时为 `null`。 */
  manifest: AllegroPackManifest | null
  checksum_ok: boolean
  payload_ok: boolean
  rows: PackImportRow[]
  entities: PackImportPlanEntity[]
  assets: { total: number; in_pack: number; url_only: number }
  /** 导入时会按 id 新建的档案记录（已存在的不覆盖）。 */
  missing_profiles: {
    manufacturer: Array<Record<string, unknown>>
    responsible: Array<Record<string, unknown>>
    safety_info: Array<Record<string, unknown>>
  }
  errors: PackImportIssue[]
  warnings: string[]
}

/** 面向 UI / IPC 的预览形状：`missing_profiles` 只给 id，不含整条记录。 */
export interface PackImportPreview {
  file_name: string
  manifest: AllegroPackManifest | null
  checksum_ok: boolean
  payload_ok: boolean
  counts: PackImportPlanCounts
  rows: PackImportRow[]
  assets: { total: number; in_pack: number; url_only: number }
  missing_profiles: { manufacturer: string[]; responsible: string[]; safety_info: string[] }
  errors: PackImportIssue[]
  warnings: string[]
}

export interface PackImportApplyResult {
  file_name: string
  manifest: AllegroPackManifest
  counts: PackImportPlanCounts
  /** 实际写入的字段数（不含 create 的实体级日志）。 */
  applied_fields: number
  written_asset_files: number
  conflicts: ConflictLog[]
  /** 有未解决冲突时为 true，与同步阻塞同口径。 */
  blocked: boolean
}

export function packLocalEntityKey(entityType: SyncedEntityType, entityId: string): string {
  return `${entityType}:${entityId}`
}

export function packLocalEditedKey(entityType: SyncedEntityType, entityId: string, field: string): string {
  return `${entityType}:${entityId}:${field}`
}

export function packAssetSortKey(productId: string, sortOrder: number): string {
  return `${productId}:${sortOrder}`
}

/** 与 `node:path` 的 `extname` 同语义，但纯字符串实现（web 入口不能用 `node:path`）。 */
function extensionOf(path: string): string {
  const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  const base = path.slice(separator + 1)
  const dot = base.lastIndexOf('.')
  return dot <= 0 ? '' : base.slice(dot)
}

/** 资产二进制在本机的相对落盘路径：`assets/<productId>/<assetId><ext>`。 */
export function assetTargetPath(productId: string, assetId: string, zipPath: string): string {
  return `assets/${productId}/${assetId}${extensionOf(zipPath)}`
}

function listOf(payload: Record<string, unknown>, key: string): Array<Record<string, unknown>> {
  const value = payload[key]
  return Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []
}

function skipRow(
  entityType: SyncedEntityType,
  entityId: string,
  key: string,
  name: string,
  reason: PackSkipReason,
): PackImportRow {
  return {
    entity_type: entityType,
    entity_id: entityId,
    key,
    name,
    action: 'skip',
    fields: [],
    reason: PACK_SKIP_REASONS[reason],
  }
}

export interface PackImportGatesInput {
  manifest: AllegroPackManifest
  payload: Record<string, unknown>
  checksum_ok: boolean
  /** 包内带二进制的资产在 zip 内的路径。 */
  asset_zip_paths: string[]
}

/**
 * 四道校验门，任一不过即整包拒绝导入：
 * format → export_type → checksum → payload 契约。
 * 返回空数组表示通过。
 */
export function checkPackImportGates(input: PackImportGatesInput): PackImportIssue[] {
  const errors: PackImportIssue[] = []
  const { manifest } = input

  if (manifest.format !== 'allegro-pack') {
    errors.push({ code: 'PACK_STRUCTURE_INVALID', message: `不是 Allegro 离线包：format=${String(manifest.format)}` })
  }
  if (manifest.export_type !== 'full') {
    errors.push({
      code: 'PACK_EXPORT_TYPE_UNSUPPORTED',
      message: `暂不支持导入 export_type=${manifest.export_type} 的离线包（增量包的 base_last_seq 语义未定）`,
    })
  }
  if (!input.checksum_ok) {
    errors.push({ code: 'PACK_CHECKSUM_MISMATCH', message: '校验和不匹配，离线包可能已被篡改或损坏' })
  }
  try {
    assertPayloadWithoutChangeLogs(input.payload)
    if (manifest.includes_assets) {
      assertAssetsMatchPayload(input.asset_zip_paths.map((path) => ({ path })), input.payload)
    }
  } catch (cause) {
    if (cause instanceof PackContractError) {
      errors.push({ code: 'PACK_PAYLOAD_INVALID', message: cause.message })
    } else {
      throw cause
    }
  }
  return errors
}

export interface PlanPackImportInput {
  file_name: string
  manifest: AllegroPackManifest | null
  payload: Record<string, unknown>
  checksum_ok: boolean
  /** 包内带二进制的资产；`zip_path` 用于推导本机落盘扩展名。 */
  assets_in_pack: Array<{ asset_id: string; zip_path: string }>
  /** 本机是否把二进制写到磁盘：桌面 true，移动端 false（从不落资产文件）。 */
  persists_asset_files: boolean
  /**
   * 本地状态视图。四道校验门任一不过时 planner 直接返回，不会读它，
   * 因此此时可以传 null（manifest 为 null 时调用方也拿不到 `created_at` 去收集）。
   */
  local: PackImportLocalView | null
  /** 结构性错误由调用方的文件读取层给出（缺文件、版本不支持、非 ZIP）。 */
  read_errors?: PackImportIssue[]
}

/**
 * 离线包导入规划（纯函数）：同输入必得同 plan，不触库、不触文件系统。
 *
 * 合并基线：包不携带 `entity_field_snapshots`（快照按 peer 维护，而离线包没有 peer），
 * 因此以**本地当前值**为基线——本机在 `manifest.created_at` 之后没改过该字段就直接采纳包内值，
 * 改过则判字段级冲突，绝不静默覆盖本地编辑。
 */
export function planPackImport(input: PlanPackImportInput): PackImportPlan {
  const plan: PackImportPlan = {
    file_name: input.file_name,
    manifest: input.manifest,
    checksum_ok: input.checksum_ok,
    payload_ok: false,
    rows: [],
    entities: [],
    assets: { total: 0, in_pack: 0, url_only: 0 },
    missing_profiles: { manufacturer: [], responsible: [], safety_info: [] },
    errors: [...(input.read_errors ?? [])],
    warnings: [],
  }

  const manifest = input.manifest
  if (!manifest) return plan

  plan.errors.push(
    ...checkPackImportGates({
      manifest,
      payload: input.payload,
      checksum_ok: input.checksum_ok,
      asset_zip_paths: input.assets_in_pack.map((asset) => asset.zip_path),
    }),
  )
  if (plan.errors.length > 0) return plan
  plan.payload_ok = true

  const local = input.local
  if (!local) {
    throw new Error('planPackImport: 校验已通过但缺少本地状态视图（local），无法逐条判定')
  }

  const since = manifest.created_at
  const entities = local.entities
  const edited = new Set(local.local_edited_fields)
  const zipPathByAssetId = new Map(input.assets_in_pack.map((asset) => [asset.asset_id, asset.zip_path]))
  const availableProductIds = new Set<string>()

  const diffFields = (
    entityType: SyncedEntityType,
    entityId: string,
    pack: Record<string, unknown>,
    values: Record<string, unknown>,
  ): PackFieldDiff[] => {
    const diffs: PackFieldDiff[] = []
    for (const field of syncFieldNames(entityType)) {
      if (field === 'deleted_at') continue
      if (!(field in pack)) continue
      const packValue = packFieldValue(field, pack[field])
      const localValue = values[field]
      if (sameMergeValue(field, localValue, packValue)) continue
      diffs.push({
        field,
        local: localValue,
        pack: packValue,
        diverged: edited.has(packLocalEditedKey(entityType, entityId, field)),
      })
    }
    return diffs
  }

  for (const entry of listOf(input.payload, 'products')) {
    const productId = String(entry.product_id ?? '')
    const sygnatura = String(entry.sygnatura ?? '')
    const packName = String(entry.name ?? '')
    if (productId.length === 0 || sygnatura.length === 0) {
      plan.rows.push({
        entity_type: 'product',
        entity_id: productId,
        key: sygnatura || productId,
        name: packName,
        action: 'skip',
        fields: [],
        reason: PACK_SKIP_REASONS.INVALID_RECORD,
      })
      continue
    }
    if (entry.deleted_at !== null && entry.deleted_at !== undefined) {
      plan.rows.push(skipRow('product', productId, sygnatura, packName, 'PACK_DELETED'))
      continue
    }

    const localProduct = entities[packLocalEntityKey('product', productId)]
    if (!localProduct) {
      if (sygnatura in local.sygnatura_index) {
        plan.rows.push(skipRow('product', productId, sygnatura, packName, 'DUPLICATE_SYGNATURA'))
        continue
      }
      availableProductIds.add(productId)
      const fields = syncFieldNames('product').filter((field) => field !== 'deleted_at' && field in entry)
      plan.rows.push({ entity_type: 'product', entity_id: productId, key: sygnatura, name: packName, action: 'create', fields })
      plan.entities.push({
        entity_type: 'product',
        entity_id: productId,
        action: 'create',
        diffs: [],
        pack: entry,
        sygnatura,
      })
      continue
    }

    availableProductIds.add(productId)
    if (localProduct.deleted_at !== null) {
      plan.rows.push(skipRow('product', productId, sygnatura, String(localProduct.name ?? ''), 'LOCAL_DELETED'))
      continue
    }

    const diffs = diffFields('product', productId, entry, localProduct.values)
    if (diffs.length === 0) {
      plan.rows.push(skipRow('product', productId, sygnatura, String(localProduct.name ?? ''), 'UNCHANGED'))
      continue
    }
    const action = diffs.some((diff) => diff.diverged) ? 'conflict' : 'update'
    plan.rows.push({
      entity_type: 'product',
      entity_id: productId,
      key: sygnatura,
      name: String(localProduct.name ?? ''),
      action,
      fields: diffs.map((diff) => diff.field),
      ...(action === 'conflict' ? { reason: '本地在离线包导出后又改过同一字段' } : {}),
    })
    plan.entities.push({ entity_type: 'product', entity_id: productId, action, diffs })
  }

  for (const raw of listOf(input.payload, 'assets')) {
    const entry = raw as PackAssetRecord
    const assetId = String(entry.asset_id ?? '')
    const productId = String(entry.product_id ?? '')
    const packName = String(entry.url ?? '')
    if (assetId.length === 0 || productId.length === 0) {
      plan.rows.push({
        entity_type: 'asset',
        entity_id: assetId,
        key: assetId,
        name: packName,
        action: 'skip',
        fields: [],
        reason: PACK_SKIP_REASONS.INVALID_RECORD,
      })
      continue
    }

    plan.assets.total += 1
    const zipPath = zipPathByAssetId.get(assetId) ?? null
    if (zipPath !== null) plan.assets.in_pack += 1
    else if (entry.url !== null && entry.url !== undefined) plan.assets.url_only += 1
    // 移动端不落二进制：包内即使带图片，本机也只按元数据处理
    const usableZipPath = input.persists_asset_files ? zipPath : null

    const productExists =
      availableProductIds.has(productId) || entities[packLocalEntityKey('product', productId)] !== undefined
    if (!productExists) {
      plan.rows.push(skipRow('asset', assetId, assetId, packName, 'ASSET_PRODUCT_MISSING'))
      continue
    }

    const localAsset = entities[packLocalEntityKey('asset', assetId)]
    if (!localAsset) {
      const filePath = usableZipPath ? assetTargetPath(productId, assetId, usableZipPath) : null
      if (!filePath && (entry.url === null || entry.url === undefined)) {
        plan.rows.push(skipRow('asset', assetId, assetId, '', 'ASSET_NO_SOURCE'))
        continue
      }
      const sortOrder = Number(entry.sort_order ?? 0)
      const holder = local.asset_sort_index[packAssetSortKey(productId, sortOrder)]
      if (holder !== undefined && holder !== assetId) {
        plan.rows.push(skipRow('asset', assetId, assetId, packName, 'ASSET_SORT_TAKEN'))
        continue
      }
      const fields = syncFieldNames('asset').filter((field) => field !== 'deleted_at' && field in entry)
      plan.rows.push({ entity_type: 'asset', entity_id: assetId, key: assetId, name: packName, action: 'create', fields })
      plan.entities.push({
        entity_type: 'asset',
        entity_id: assetId,
        action: 'create',
        diffs: [],
        pack: entry,
        asset: { entry, zip_path: zipPath, file_path: filePath },
      })
      continue
    }

    if (localAsset.deleted_at !== null) {
      plan.rows.push(skipRow('asset', assetId, assetId, packName, 'LOCAL_DELETED'))
      continue
    }
    const diffs = diffFields('asset', assetId, entry, localAsset.values)
    // 只在「本机没有这份二进制」时才重写 file_path：同库往返导入不应被判成更新
    const targetPath = usableZipPath
      ? assetTargetPath(String(localAsset.product_id ?? productId), assetId, usableZipPath)
      : null
    const needsFileWrite =
      targetPath !== null && (String(localAsset.file_path ?? '') !== targetPath || localAsset.file_exists !== true)
    const filePath = needsFileWrite ? targetPath : null
    if (diffs.length === 0 && !filePath) {
      plan.rows.push(skipRow('asset', assetId, assetId, packName, 'UNCHANGED'))
      continue
    }
    const action = diffs.some((diff) => diff.diverged) ? 'conflict' : 'update'
    plan.rows.push({
      entity_type: 'asset',
      entity_id: assetId,
      key: assetId,
      name: packName,
      action,
      fields: diffs.map((diff) => diff.field),
      ...(action === 'conflict' ? { reason: '本地在离线包导出后又改过同一字段' } : {}),
    })
    plan.entities.push({
      entity_type: 'asset',
      entity_id: assetId,
      action,
      diffs,
      asset: { entry, zip_path: zipPath, file_path: filePath },
    })
  }

  plan.missing_profiles = collectMissingProfiles(input.payload, local.profile_ids)
  const missingTotal =
    plan.missing_profiles.manufacturer.length +
    plan.missing_profiles.responsible.length +
    plan.missing_profiles.safety_info.length
  if (missingTotal > 0) {
    plan.warnings.push(`将按 id 新建 ${missingTotal} 个本地缺失的档案/安全信息模板，已存在的不覆盖`)
  }
  if (!manifest.includes_assets) {
    plan.warnings.push(
      '离线包不含图片二进制，仅导入资产元数据（asset_id/url/checksum/size 与排序、AI 标记）；本地不存在且无 URL 的纯文件图片无法建条，将跳过',
    )
  }
  if (!input.persists_asset_files && plan.assets.in_pack > 0) {
    plan.warnings.push(`本机不落盘图片二进制，包内 ${plan.assets.in_pack} 张图片仅按元数据导入`)
  }
  if (listOf(input.payload, 'product_templates').length > 0 || listOf(input.payload, 'category_param_defs').length > 0) {
    plan.warnings.push('包内商品模板与类目参数定义不在本期导入范围，已忽略')
  }

  return plan
}

type ProfileTable = 'manufacturer_profiles' | 'responsible_person_profiles' | 'safety_info_templates'

function idKeyOf(table: ProfileTable): string {
  return table === 'safety_info_templates' ? 'template_id' : 'profile_id'
}

/** 包内档案本地缺失即补，已存在一律不覆盖（档案是引用数据，不做字段级合并）。 */
function collectMissingProfiles(
  payload: Record<string, unknown>,
  profileIds: PackImportLocalView['profile_ids'],
): PackImportPlan['missing_profiles'] {
  const pick = (table: ProfileTable, payloadKey: string, existing: string[]): Array<Record<string, unknown>> => {
    const idKey = idKeyOf(table)
    const known = new Set(existing)
    return listOf(payload, payloadKey).filter((entry) => {
      const id = String(entry[idKey] ?? '')
      return id.length > 0 && !known.has(id)
    })
  }
  return {
    manufacturer: pick('manufacturer_profiles', 'manufacturer_profiles', profileIds.manufacturer),
    responsible: pick('responsible_person_profiles', 'responsible_person_profiles', profileIds.responsible),
    safety_info: pick('safety_info_templates', 'safety_info_templates', profileIds.safety_info),
  }
}

export function packImportCounts(rows: PackImportRow[], warnings: number): PackImportPlanCounts {
  return {
    create: rows.filter((row) => row.action === 'create').length,
    update: rows.filter((row) => row.action === 'update').length,
    conflict: rows.filter((row) => row.action === 'conflict').length,
    skip: rows.filter((row) => row.action === 'skip').length,
    warnings,
  }
}

/** plan → 预览：丢掉 `entities`（含整条包记录与二进制路径），档案只留 id。 */
export function toPackImportPreview(plan: PackImportPlan): PackImportPreview {
  return {
    file_name: plan.file_name,
    manifest: plan.manifest,
    checksum_ok: plan.checksum_ok,
    payload_ok: plan.payload_ok,
    counts: packImportCounts(plan.rows, plan.warnings.length),
    rows: plan.rows,
    assets: { total: plan.assets.total, in_pack: plan.assets.in_pack, url_only: plan.assets.url_only },
    missing_profiles: {
      manufacturer: plan.missing_profiles.manufacturer.map((entry) => String(entry.profile_id ?? '')),
      responsible: plan.missing_profiles.responsible.map((entry) => String(entry.profile_id ?? '')),
      safety_info: plan.missing_profiles.safety_info.map((entry) => String(entry.template_id ?? '')),
    },
    errors: plan.errors,
    warnings: plan.warnings,
  }
}
