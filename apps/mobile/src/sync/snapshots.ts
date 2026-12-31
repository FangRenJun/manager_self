import { sameMergeValue } from '@allegro/core/web'
import type { ChangeEntityType } from '@allegro/core/web'

import type { MobileDb } from '../db/sqlite'
import { canonicalizeSyncValue, isSyncedEntityType, readEntityValue } from './entities'

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** 每个 peer 的字段级共识基线（`base`），表结构与桌面一致。 */
export async function getSnapshotBase(
  db: MobileDb,
  input: { entityType: ChangeEntityType; entityId: string; field: string; peerDeviceId: string },
): Promise<{ found: boolean; value: unknown }> {
  const rows = await db.query(
    `SELECT base_value FROM entity_field_snapshots
     WHERE entity_type = ? AND entity_id = ? AND field = ? AND peer_device_id = ?`,
    [input.entityType, input.entityId, input.field, input.peerDeviceId],
  )
  if (!rows[0]) return { found: false, value: null }
  return { found: true, value: parseJson(rows[0].base_value) }
}

export async function setSnapshotBase(
  db: MobileDb,
  input: {
    entityType: ChangeEntityType
    entityId: string
    field: string
    peerDeviceId: string
    value: unknown
    now: string
  },
): Promise<void> {
  await db.run(
    `INSERT INTO entity_field_snapshots (entity_type, entity_id, field, peer_device_id, base_value, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (entity_type, entity_id, field, peer_device_id)
     DO UPDATE SET base_value = excluded.base_value, updated_at = excluded.updated_at`,
    [
      input.entityType,
      input.entityId,
      input.field,
      input.peerDeviceId,
      input.value === undefined || input.value === null ? null : JSON.stringify(input.value),
      input.now,
    ],
  )
}

/** 本机是否有「快照之后又改过」的字段（用于软删除的实体级冲突判定）。 */
export async function hasLocalDivergence(
  db: MobileDb,
  input: { entityType: ChangeEntityType; entityId: string; peerDeviceId: string; excludeField?: string },
): Promise<boolean> {
  if (!isSyncedEntityType(input.entityType)) return false
  const rows = await db.query(
    `SELECT field, base_value FROM entity_field_snapshots
     WHERE entity_type = ? AND entity_id = ? AND peer_device_id = ?`,
    [input.entityType, input.entityId, input.peerDeviceId],
  )

  for (const row of rows) {
    const field = String(row.field)
    if (field === input.excludeField) continue
    const current = await readEntityValue(db, input.entityType, input.entityId, field)
    if (current === undefined) continue
    const base = parseJson(row.base_value)
    const comparable = field === 'category_params'
    const left = comparable ? canonicalizeSyncValue(base) : base
    const right = comparable ? canonicalizeSyncValue(current) : current
    if (!sameMergeValue(field, left, right)) return true
  }
  return false
}
