import {
  SYNC_FIELD_SPECS,
  decodeSyncValue,
  packAssetSortKey,
  packLocalEditedKey,
  packLocalEntityKey,
  syncFieldNames,
} from '@allegro/core/web'
import type { PackImportLocalView, SyncedEntityType } from '@allegro/core/web'

import type { MobileDb } from '../db/sqlite'

/** 整行一次解码成领域值，与桌面 `packImportService.collectLocalView` 同口径。 */
function decodeRow(entityType: SyncedEntityType, row: Record<string, unknown>): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  for (const field of syncFieldNames(entityType)) {
    const spec = SYNC_FIELD_SPECS[entityType][field]
    values[field] = decodeSyncValue(spec.kind, row[spec.column])
  }
  return values
}

/**
 * 收集 core planner 需要的本地状态。
 *
 * 移动端从不落资产二进制（全项目零 `Filesystem` 写入资产的路径），因此不提供 `file_exists`；
 * planner 在 `persists_asset_files=false` 时也不会读它。
 */
export async function collectPackLocalView(
  db: MobileDb,
  input: { deviceId: string; since: string },
): Promise<PackImportLocalView> {
  const view: PackImportLocalView = {
    entities: {},
    sygnatura_index: {},
    asset_sort_index: {},
    profile_ids: { manufacturer: [], responsible: [], safety_info: [] },
    local_edited_fields: [],
  }

  for (const row of await db.query('SELECT * FROM products')) {
    const productId = String(row.product_id)
    const sygnatura = String(row.sygnatura ?? '')
    view.entities[packLocalEntityKey('product', productId)] = {
      entity_type: 'product',
      entity_id: productId,
      deleted_at: (row.deleted_at as string | null) ?? null,
      values: decodeRow('product', row),
      sygnatura,
      name: String(row.name ?? ''),
    }
    // 与桌面 `findProductBySygnatura` 同口径：已删除商品也占位，避免包内商品撞上同一个 EXTERNAL_ID
    if (sygnatura.length > 0) view.sygnatura_index[sygnatura] = productId
  }

  for (const row of await db.query('SELECT * FROM assets')) {
    const assetId = String(row.asset_id)
    const productId = String(row.product_id ?? '')
    const deletedAt = (row.deleted_at as string | null) ?? null
    view.entities[packLocalEntityKey('asset', assetId)] = {
      entity_type: 'asset',
      entity_id: assetId,
      deleted_at: deletedAt,
      values: decodeRow('asset', row),
      product_id: productId,
      file_path: (row.file_path as string | null) ?? null,
    }
    if (deletedAt === null) {
      view.asset_sort_index[packAssetSortKey(productId, Number(row.sort_order ?? 0))] = assetId
    }
  }

  const pickIds = async (table: string, idColumn: string): Promise<string[]> =>
    (await db.query(`SELECT ${idColumn} AS id FROM ${table}`)).map((row) => String(row.id))
  view.profile_ids = {
    manufacturer: await pickIds('manufacturer_profiles', 'profile_id'),
    responsible: await pickIds('responsible_person_profiles', 'profile_id'),
    safety_info: await pickIds('safety_info_templates', 'template_id'),
  }

  const edits = await db.query(
    `SELECT entity_type, entity_id, field FROM change_logs WHERE device_id = ? AND changed_at > ?`,
    [input.deviceId, input.since],
  )
  for (const edit of edits) {
    const entityType = String(edit.entity_type)
    if (entityType !== 'product' && entityType !== 'asset') continue
    view.local_edited_fields.push(packLocalEditedKey(entityType, String(edit.entity_id), String(edit.field)))
  }

  return view
}
