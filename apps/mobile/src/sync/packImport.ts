import {
  ENTITY_LEVEL_FIELD,
  PackVersionError,
  assetIdFromPath,
  buildConflict,
  checkPackImportGates,
  conflictsBlockSync,
  logFieldValue,
  packFieldValue,
  packImportCounts,
  planPackImport,
  readAllegroPack,
  syncFieldNames,
  toPackImportPreview,
} from '@allegro/core/web'
import type {
  AllegroPackManifest,
  ConflictLog,
  PackAssetBytes,
  PackImportApplyResult,
  PackImportIssue,
  PackImportPlan,
  PackImportPreview,
  SyncedEntityType,
} from '@allegro/core/web'

import type { MobileDb } from '../db/sqlite'
import { logFieldChange } from '../repositories/changeLog'
import { countUnresolvedConflicts, persistConflict } from './conflicts'
import { applyEntityValue, insertEntityFromCreate, latestLocalLog, readEntityValue } from './entities'
import { collectPackLocalView } from './packLocal'
import type { PackFilePort } from './packFilePort'

export interface MobilePackImportContext {
  deviceId: string
  now?: string
}

interface ReadPackResult {
  manifest: AllegroPackManifest | null
  payload: Record<string, unknown>
  checksumOk: boolean
  assets: PackAssetBytes[]
  errors: PackImportIssue[]
}

async function readPack(port: PackFilePort, fileName: string): Promise<ReadPackResult> {
  const empty = { manifest: null, payload: {}, checksumOk: false, assets: [] as PackAssetBytes[] }
  let bytes: Uint8Array
  try {
    bytes = await port.readBytes(fileName)
  } catch (cause) {
    return {
      ...empty,
      errors: [
        {
          code: 'PACK_FILE_MISSING',
          message: `离线包读取失败：${fileName}（${cause instanceof Error ? cause.message : String(cause)}）`,
        },
      ],
    }
  }
  try {
    const read = await readAllegroPack(bytes)
    return {
      manifest: read.manifest,
      payload: read.payload,
      checksumOk: read.checksum_ok,
      assets: read.assets,
      errors: [],
    }
  } catch (cause) {
    const code = cause instanceof PackVersionError ? 'PACK_VERSION_UNSUPPORTED' : 'PACK_STRUCTURE_INVALID'
    return {
      ...empty,
      errors: [{ code, message: cause instanceof Error ? cause.message : String(cause) }],
    }
  }
}

async function buildPlan(
  db: MobileDb,
  port: PackFilePort,
  fileName: string,
  ctx: MobilePackImportContext,
): Promise<PackImportPlan> {
  const read = await readPack(port, fileName)
  const assetsInPack = read.assets.map((asset) => ({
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

  return planPackImport({
    file_name: fileName,
    manifest,
    payload: read.payload,
    checksum_ok: read.checksumOk,
    assets_in_pack: assetsInPack,
    // 移动端从不持有图片二进制：包内即使带图，也只按元数据导入，`written_asset_files` 恒为 0
    persists_asset_files: false,
    local: gatesOk
      ? await collectPackLocalView(db, {
          deviceId: ctx.deviceId,
          since: (manifest as AllegroPackManifest).created_at,
        })
      : null,
    read_errors: read.errors,
  })
}

/** 只读预览：不写库、不落文件。 */
export async function previewMobilePackImport(
  db: MobileDb,
  port: PackFilePort,
  fileName: string,
  ctx: MobilePackImportContext,
): Promise<PackImportPreview> {
  return toPackImportPreview(await buildPlan(db, port, fileName, ctx))
}

async function insertMissingProfiles(db: MobileDb, plan: PackImportPlan, now: string): Promise<void> {
  for (const entry of plan.missing_profiles.manufacturer) {
    await db.run(
      `INSERT INTO manufacturer_profiles (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(entry.profile_id),
        String(entry.name ?? ''),
        String(entry.address_line ?? ''),
        String(entry.postal_city ?? ''),
        String(entry.country ?? 'PL'),
        String(entry.email ?? ''),
        String(entry.phone ?? ''),
        now,
        now,
      ],
    )
  }
  for (const entry of plan.missing_profiles.responsible) {
    await db.run(
      `INSERT INTO responsible_person_profiles (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(entry.profile_id),
        String(entry.name ?? ''),
        String(entry.address_line ?? ''),
        String(entry.postal_city ?? ''),
        String(entry.country ?? 'PL'),
        String(entry.email ?? ''),
        String(entry.phone ?? ''),
        now,
        now,
      ],
    )
  }
  for (const entry of plan.missing_profiles.safety_info) {
    await db.run(
      `INSERT INTO safety_info_templates (template_id, name, category_scope, content_pl, requires_manual_confirm, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        String(entry.template_id),
        String(entry.name ?? ''),
        entry.category_scope === null || entry.category_scope === undefined ? null : String(entry.category_scope),
        String(entry.content_pl ?? ''),
        entry.requires_manual_confirm === false ? 0 : 1,
        now,
        now,
      ],
    )
  }
}

/** 一个商品只允许一张缩略图（`ux_assets_single_thumbnail`）；导入缩略图时把同商品其它图片降级并记日志。 */
async function demoteOtherThumbnails(
  db: MobileDb,
  productId: string,
  assetId: string,
  deviceId: string,
  now: string,
): Promise<number> {
  const others = await db.query(
    `SELECT asset_id FROM assets
     WHERE product_id = ? AND is_thumbnail = 1 AND deleted_at IS NULL AND asset_id <> ?`,
    [productId, assetId],
  )
  for (const other of others) {
    const otherId = String(other.asset_id)
    await db.run('UPDATE assets SET is_thumbnail = 0 WHERE asset_id = ?', [otherId])
    await logFieldChange(db, {
      entity_type: 'asset',
      entity_id: otherId,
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
 * 应用导入：一个事务内写库。移动端不落任何二进制，因此不存在桌面那种
 * 「先写文件再开事务」的顺序问题；`written_asset_files` 恒为 0。
 */
export async function applyMobilePackImport(
  db: MobileDb,
  port: PackFilePort,
  fileName: string,
  ctx: MobilePackImportContext,
): Promise<PackImportApplyResult> {
  const plan = await buildPlan(db, port, fileName, ctx)
  if (plan.errors.length > 0) {
    throw new Error(`离线包校验未通过，无法导入：${plan.errors.map((issue) => issue.message).join('；')}`)
  }
  const manifest = plan.manifest as AllegroPackManifest
  const now = ctx.now ?? new Date().toISOString()
  let appliedFields = 0
  const conflicts: ConflictLog[] = []

  const applyField = async (
    entityType: SyncedEntityType,
    entityId: string,
    field: string,
    value: unknown,
  ): Promise<void> => {
    const previous = await readEntityValue(db, entityType, entityId, field)
    if (!(await applyEntityValue(db, entityType, entityId, field, value, now))) return
    await logFieldChange(db, {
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

  await db.transaction(async () => {
    await insertMissingProfiles(db, plan, now)

    for (const entity of plan.entities) {
      if (entity.action === 'create') {
        if (entity.entity_type === 'product') {
          const pack = entity.pack as Record<string, unknown>
          await insertEntityFromCreate(db, {
            entityId: entity.entity_id,
            sygnatura: entity.sygnatura ?? '',
            now,
          })
          await logFieldChange(db, {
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
            await applyField('product', entity.entity_id, field, packFieldValue(field, pack[field]))
          }
        } else {
          const asset = entity.asset as { entry: Record<string, unknown> }
          const productId = String(asset.entry.product_id)
          await db.run(
            `INSERT INTO assets (asset_id, product_id, file_path, url, checksum, size, sort_order,
                                 is_thumbnail, is_ai_generated, needs_ai_watermark, created_at)
             VALUES (?, ?, NULL, ?, NULL, NULL, ?, 0, 0, 0, ?)`,
            [
              entity.entity_id,
              productId,
              asset.entry.url === null || asset.entry.url === undefined ? null : String(asset.entry.url),
              Number(asset.entry.sort_order ?? 0),
              now,
            ],
          )
          await logFieldChange(db, {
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
              appliedFields += await demoteOtherThumbnails(db, productId, entity.entity_id, ctx.deviceId, now)
            }
            await applyField('asset', entity.entity_id, field, value)
          }
        }
        continue
      }

      for (const diff of entity.diffs) {
        if (diff.diverged) {
          const localLog = await latestLocalLog(db, {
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
          const rows = await db.query('SELECT product_id FROM assets WHERE asset_id = ?', [entity.entity_id])
          appliedFields += await demoteOtherThumbnails(
            db,
            String(rows[0]?.product_id ?? ''),
            entity.entity_id,
            ctx.deviceId,
            now,
          )
        }
        await applyField(entity.entity_type, entity.entity_id, diff.field, diff.pack)
      }
    }

    for (const conflict of conflicts) await persistConflict(db, conflict)
  })

  return {
    file_name: plan.file_name,
    manifest,
    counts: packImportCounts(plan.rows, plan.warnings.length),
    applied_fields: appliedFields,
    written_asset_files: 0,
    conflicts,
    blocked: conflictsBlockSync(conflicts) || (await countUnresolvedConflicts(db)) > 0,
  }
}
