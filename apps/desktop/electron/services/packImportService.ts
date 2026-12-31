import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

import type { DatabaseSync } from 'node:sqlite'

import {
  ENTITY_LEVEL_FIELD,
  PACK_SKIP_REASONS,
  PackVersionError,
  SYNC_FIELD_SPECS,
  assetIdFromPath,
  buildConflict,
  checkPackImportGates,
  conflictsBlockSync,
  decodeSyncValue,
  logFieldValue,
  packAssetSortKey,
  packFieldValue,
  packImportCounts,
  packLocalEditedKey,
  packLocalEntityKey,
  planPackImport,
  readAllegroPack,
  syncFieldNames,
  toPackImportPreview,
} from '@allegro/core'
import type {
  AllegroPackManifest,
  ConflictLog,
  PackAssetBytes,
  PackImportApplyResult,
  PackImportIssue,
  PackImportLocalView,
  PackImportPlan,
  PackImportPreview,
  PackImportRow,
  PackSkipReason,
  SyncedEntityType,
} from '@allegro/core'

import { countUnresolvedConflicts, persistConflict } from '../sync/conflictStore'
import {
  applyEntityValue,
  insertEntityFromCreate,
  latestLocalLog,
  readEntityRow,
  readEntityValue,
} from '../sync/entitySync'
import { ServiceError } from './errors'
import { logFieldChange } from './logService'

/** 判定逻辑（四道校验门、逐条 create/update/conflict/skip、跳过原因）统一在 core `pack/pack-import-plan.ts`。 */
export { PACK_SKIP_REASONS }
export type { PackImportApplyResult, PackImportIssue, PackImportPreview, PackImportRow, PackSkipReason }

export interface PackImportContext {
  /** 资产二进制相对该目录（`assets/<productId>/<assetId>.<ext>`）。 */
  userDataDir: string
  deviceId: string
  now?: string
}

interface ReadPackFileResult {
  manifest: AllegroPackManifest | null
  payload: Record<string, unknown>
  checksumOk: boolean
  assetBytes: PackAssetBytes[]
  errors: PackImportIssue[]
}

async function readPackFile(filePath: string): Promise<ReadPackFileResult> {
  if (!existsSync(filePath)) {
    return {
      manifest: null,
      payload: {},
      checksumOk: false,
      assetBytes: [],
      errors: [{ code: 'PACK_FILE_MISSING', message: `离线包不存在：${basename(filePath)}` }],
    }
  }
  const bytes = new Uint8Array(readFileSync(filePath))
  try {
    const read = await readAllegroPack(bytes)
    return {
      manifest: read.manifest,
      payload: read.payload,
      checksumOk: read.checksum_ok,
      assetBytes: read.assets,
      errors: [],
    }
  } catch (cause) {
    const code = cause instanceof PackVersionError ? 'PACK_VERSION_UNSUPPORTED' : 'PACK_STRUCTURE_INVALID'
    return {
      manifest: null,
      payload: {},
      checksumOk: false,
      assetBytes: [],
      errors: [{ code, message: cause instanceof Error ? cause.message : String(cause) }],
    }
  }
}

/** 整行一次解码成领域值，避免每个字段重查一次库。 */
function decodeRow(entityType: SyncedEntityType, row: Record<string, unknown>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const field of syncFieldNames(entityType)) {
    const spec = SYNC_FIELD_SPECS[entityType][field]
    values[field] = decodeSyncValue(spec.kind, row[spec.column])
  }
  return values
}

/**
 * 收集 planner 需要的本地状态。只在校验门全过之后调用（`since` 取自 `manifest.created_at`）。
 * `local_edited_fields` 是「采纳包内值」还是「判冲突」的唯一依据，必须限定本机 device_id。
 */
function collectLocalView(db: DatabaseSync, ctx: PackImportContext, since: string): PackImportLocalView {
  const view: PackImportLocalView = {
    entities: {},
    sygnatura_index: {},
    asset_sort_index: {},
    profile_ids: { manufacturer: [], responsible: [], safety_info: [] },
    local_edited_fields: [],
  }

  const products = db.prepare('SELECT * FROM products').all() as Array<Record<string, unknown>>
  for (const row of products) {
    const productId = String(row.product_id)
    view.entities[packLocalEntityKey('product', productId)] = {
      entity_type: 'product',
      entity_id: productId,
      deleted_at: (row.deleted_at as string | null) ?? null,
      values: decodeRow('product', row),
      sygnatura: String(row.sygnatura ?? ''),
      name: String(row.name ?? ''),
    }
    const sygnatura = String(row.sygnatura ?? '')
    if (sygnatura.length > 0) view.sygnatura_index[sygnatura] = productId
  }

  const assets = db.prepare('SELECT * FROM assets').all() as Array<Record<string, unknown>>
  for (const row of assets) {
    const assetId = String(row.asset_id)
    const productId = String(row.product_id ?? '')
    const filePath = (row.file_path as string | null) ?? null
    const deletedAt = (row.deleted_at as string | null) ?? null
    view.entities[packLocalEntityKey('asset', assetId)] = {
      entity_type: 'asset',
      entity_id: assetId,
      deleted_at: deletedAt,
      values: decodeRow('asset', row),
      product_id: productId,
      file_path: filePath,
      file_exists: filePath !== null && filePath.length > 0 && existsSync(join(ctx.userDataDir, filePath)),
    }
    if (deletedAt === null) {
      view.asset_sort_index[packAssetSortKey(productId, Number(row.sort_order ?? 0))] = assetId
    }
  }

  const pickIds = (table: string, idColumn: string): string[] =>
    (db.prepare(`SELECT ${idColumn} AS id FROM ${table}`).all() as Array<{ id: string }>).map((row) => String(row.id))
  view.profile_ids = {
    manufacturer: pickIds('manufacturer_profiles', 'profile_id'),
    responsible: pickIds('responsible_person_profiles', 'profile_id'),
    safety_info: pickIds('safety_info_templates', 'template_id'),
  }

  const edits = db
    .prepare(
      `SELECT entity_type, entity_id, field FROM change_logs
       WHERE device_id = ? AND changed_at > ?`,
    )
    .all(ctx.deviceId, since) as Array<{ entity_type: string; entity_id: string; field: string }>
  for (const edit of edits) {
    if (edit.entity_type !== 'product' && edit.entity_type !== 'asset') continue
    view.local_edited_fields.push(packLocalEditedKey(edit.entity_type, edit.entity_id, edit.field))
  }

  return view
}

async function buildPlan(
  db: DatabaseSync,
  filePath: string,
  ctx: PackImportContext,
): Promise<{ plan: PackImportPlan; assetBytes: PackAssetBytes[] }> {
  const fileName = basename(filePath)
  const read = await readPackFile(filePath)
  const assetsInPack = read.assetBytes.map((asset) => ({
    asset_id: assetIdFromPath(asset.path),
    zip_path: asset.path,
  }))

  const manifest = read.manifest
  const gatesOk =
    manifest !== null &&
    read.errors.length === 0 &&
    checkPackImportGates({
      manifest,
      payload: read.payload,
      checksum_ok: read.checksumOk,
      asset_zip_paths: assetsInPack.map((asset) => asset.zip_path),
    }).length === 0

  const plan = planPackImport({
    file_name: fileName,
    manifest,
    payload: read.payload,
    checksum_ok: read.checksumOk,
    assets_in_pack: assetsInPack,
    persists_asset_files: true,
    // 校验门任一不过时 planner 直接返回，不读本地状态；manifest 为 null 时也无从取 `created_at`
    local: gatesOk ? collectLocalView(db, ctx, (manifest as AllegroPackManifest).created_at) : null,
    read_errors: read.errors,
  })
  return { plan, assetBytes: read.assetBytes }
}

/** 只读预览：解析离线包并逐条判定「新建/更新/冲突/跳过」，不写库、不落文件。 */
export async function previewPackImport(
  db: DatabaseSync,
  filePath: string,
  ctx: PackImportContext,
): Promise<PackImportPreview> {
  return toPackImportPreview((await buildPlan(db, filePath, ctx)).plan)
}

function insertMissingProfiles(db: DatabaseSync, plan: PackImportPlan, now: string): void {
  for (const entry of plan.missing_profiles.manufacturer) {
    db.prepare(
      `INSERT INTO manufacturer_profiles (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      String(entry.profile_id),
      String(entry.name ?? ''),
      String(entry.address_line ?? ''),
      String(entry.postal_city ?? ''),
      String(entry.country ?? 'PL'),
      String(entry.email ?? ''),
      String(entry.phone ?? ''),
      now,
      now,
    )
  }
  for (const entry of plan.missing_profiles.responsible) {
    db.prepare(
      `INSERT INTO responsible_person_profiles (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      String(entry.profile_id),
      String(entry.name ?? ''),
      String(entry.address_line ?? ''),
      String(entry.postal_city ?? ''),
      String(entry.country ?? 'PL'),
      String(entry.email ?? ''),
      String(entry.phone ?? ''),
      now,
      now,
    )
  }
  for (const entry of plan.missing_profiles.safety_info) {
    db.prepare(
      `INSERT INTO safety_info_templates (template_id, name, category_scope, content_pl, requires_manual_confirm, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      String(entry.template_id),
      String(entry.name ?? ''),
      entry.category_scope === null || entry.category_scope === undefined ? null : String(entry.category_scope),
      String(entry.content_pl ?? ''),
      entry.requires_manual_confirm === false ? 0 : 1,
      now,
      now,
    )
  }
}

function insertAssetRow(
  db: DatabaseSync,
  input: { assetId: string; productId: string; filePath: string | null; url: string | null; sortOrder: number; now: string },
): void {
  db.prepare(
    `INSERT INTO assets (asset_id, product_id, file_path, url, checksum, size, sort_order,
                         is_thumbnail, is_ai_generated, needs_ai_watermark, created_at)
     VALUES (?, ?, ?, ?, NULL, NULL, ?, 0, 0, 0, ?)`,
  ).run(input.assetId, input.productId, input.filePath, input.url, input.sortOrder, input.now)
}

/** 一个商品只允许一张缩略图（`ux_assets_single_thumbnail`）；导入缩略图时把同商品其它图片降级并记日志。 */
function demoteOtherThumbnails(db: DatabaseSync, productId: string, assetId: string, deviceId: string, now: string): number {
  const others = db
    .prepare(
      `SELECT asset_id FROM assets
       WHERE product_id = ? AND is_thumbnail = 1 AND deleted_at IS NULL AND asset_id <> ?`,
    )
    .all(productId, assetId) as Array<{ asset_id: string }>
  for (const other of others) {
    db.prepare('UPDATE assets SET is_thumbnail = 0 WHERE asset_id = ?').run(other.asset_id)
    logFieldChange(db, {
      entity_type: 'asset',
      entity_id: other.asset_id,
      field: 'is_thumbnail',
      action: 'update',
      old_value: true,
      new_value: false,
      device_id: deviceId,
      source: 'pack',
      changed_at: now,
    })
  }
  return others.length
}

/**
 * 应用导入：先落资产二进制，再在一个事务里写库。
 * 事务失败只会留下无引用的孤儿文件，不会出现「库里有 file_path、磁盘上没文件」。
 */
export async function applyPackImport(
  db: DatabaseSync,
  filePath: string,
  ctx: PackImportContext,
): Promise<PackImportApplyResult> {
  const { plan, assetBytes } = await buildPlan(db, filePath, ctx)
  if (plan.errors.length > 0) {
    throw new ServiceError(
      'PACK_IMPORT_BLOCKED',
      `离线包校验未通过，无法导入：${plan.errors.map((issue) => issue.message).join('；')}`,
    )
  }
  const manifest = plan.manifest as AllegroPackManifest
  const now = ctx.now ?? new Date().toISOString()
  const bytesByZipPath = new Map(assetBytes.map((asset) => [asset.path, asset]))

  let writtenFiles = 0
  for (const entity of plan.entities) {
    const asset = entity.asset
    if (!asset?.zip_path || !asset.file_path) continue
    const bytes = bytesByZipPath.get(asset.zip_path)
    if (!bytes) continue
    const absolute = join(ctx.userDataDir, asset.file_path)
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, Buffer.from(bytes.bytes))
    writtenFiles += 1
  }

  let appliedFields = 0
  const conflicts: ConflictLog[] = []

  const applyField = (entityType: SyncedEntityType, entityId: string, field: string, value: unknown): void => {
    const previous = readEntityValue(db, entityType, entityId, field)
    if (!applyEntityValue(db, entityType, entityId, field, value, now)) return
    logFieldChange(db, {
      entity_type: entityType,
      entity_id: entityId,
      field,
      action: 'update',
      old_value: previous,
      new_value: logFieldValue(field, value),
      device_id: ctx.deviceId,
      source: 'pack',
      changed_at: now,
    })
    appliedFields += 1
  }

  db.exec('BEGIN')
  try {
    insertMissingProfiles(db, plan, now)

    for (const entity of plan.entities) {
      if (entity.action === 'create') {
        if (entity.entity_type === 'product') {
          const pack = entity.pack as Record<string, unknown>
          insertEntityFromCreate(db, { entityId: entity.entity_id, sygnatura: entity.sygnatura ?? '', now })
          logFieldChange(db, {
            entity_type: 'product',
            entity_id: entity.entity_id,
            field: ENTITY_LEVEL_FIELD,
            action: 'create',
            old_value: null,
            new_value: { product_id: entity.entity_id, sygnatura: entity.sygnatura ?? '' },
            device_id: ctx.deviceId,
            source: 'pack',
            changed_at: now,
          })
          for (const field of syncFieldNames('product')) {
            if (field === 'deleted_at' || !(field in pack)) continue
            applyField('product', entity.entity_id, field, packFieldValue(field, pack[field]))
          }
        } else {
          const asset = entity.asset as { entry: Record<string, unknown>; file_path: string | null }
          const productId = String(asset.entry.product_id)
          insertAssetRow(db, {
            assetId: entity.entity_id,
            productId,
            filePath: asset.file_path,
            url: asset.entry.url === null || asset.entry.url === undefined ? null : String(asset.entry.url),
            sortOrder: Number(asset.entry.sort_order ?? 0),
            now,
          })
          logFieldChange(db, {
            entity_type: 'asset',
            entity_id: entity.entity_id,
            field: ENTITY_LEVEL_FIELD,
            action: 'create',
            old_value: null,
            new_value: { asset_id: entity.entity_id, product_id: productId },
            device_id: ctx.deviceId,
            source: 'pack',
            changed_at: now,
          })
          for (const field of syncFieldNames('asset')) {
            if (field === 'deleted_at' || field === 'sort_order' || !(field in asset.entry)) continue
            const value = packFieldValue(field, asset.entry[field])
            if (field === 'is_thumbnail' && value === true) {
              appliedFields += demoteOtherThumbnails(db, productId, entity.entity_id, ctx.deviceId, now)
            }
            applyField('asset', entity.entity_id, field, value)
          }
        }
        continue
      }

      for (const diff of entity.diffs) {
        if (diff.diverged) {
          const localLog = latestLocalLog(db, {
            entityType: entity.entity_type,
            entityId: entity.entity_id,
            field: diff.field,
            deviceId: ctx.deviceId,
          })
          conflicts.push(
            buildConflict({
              entity_type: entity.entity_type,
              entity_id: entity.entity_id,
              field: diff.field,
              base_value: null,
              local: { value: diff.local, device_id: ctx.deviceId, seq: localLog?.seq ?? null, changed_at: now },
              remote: { value: diff.pack, device_id: manifest.device_id, seq: null, changed_at: manifest.created_at },
            }),
          )
          continue
        }
        if (entity.entity_type === 'asset' && diff.field === 'is_thumbnail' && diff.pack === true) {
          const row = readEntityRow(db, 'asset', entity.entity_id)
          appliedFields += demoteOtherThumbnails(db, String(row?.product_id ?? ''), entity.entity_id, ctx.deviceId, now)
        }
        applyField(entity.entity_type, entity.entity_id, diff.field, diff.pack)
      }

      // `file_path` 不在同步白名单内（各机路径不同），包内带二进制时按本机布局重写
      const asset = entity.asset
      if (asset?.zip_path && asset.file_path) {
        db.prepare('UPDATE assets SET file_path = ? WHERE asset_id = ?').run(asset.file_path, entity.entity_id)
      }
    }

    for (const conflict of conflicts) persistConflict(db, conflict)
    db.exec('COMMIT')
  } catch (cause) {
    db.exec('ROLLBACK')
    throw cause
  }

  return {
    file_name: plan.file_name,
    manifest,
    counts: packImportCounts(plan.rows, plan.warnings.length),
    applied_fields: appliedFields,
    written_asset_files: writtenFiles,
    conflicts,
    blocked: conflictsBlockSync(conflicts) || countUnresolvedConflicts(db) > 0,
  }
}
