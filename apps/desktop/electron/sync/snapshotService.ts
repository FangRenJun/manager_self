import type { DatabaseSync } from 'node:sqlite'

import { sameMergeValue } from '@allegro/core'
import type { ChangeEntityType } from '@allegro/core'

import { canonicalizeSyncValue, isSyncedEntityType, readEntityValue } from './entitySync'

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/** 每个 peer 的字段级共识基线（`base`）。 */
export function getSnapshotBase(
  db: DatabaseSync,
  input: { entityType: ChangeEntityType; entityId: string; field: string; peerDeviceId: string },
): { found: boolean; value: unknown } {
  const row = db
    .prepare(
      `SELECT base_value FROM entity_field_snapshots
       WHERE entity_type = ? AND entity_id = ? AND field = ? AND peer_device_id = ?`,
    )
    .get(input.entityType, input.entityId, input.field, input.peerDeviceId) as { base_value: string | null } | undefined
  if (!row) return { found: false, value: null }
  return { found: true, value: parseJson(row.base_value) }
}

export function setSnapshotBase(
  db: DatabaseSync,
  input: {
    entityType: ChangeEntityType
    entityId: string
    field: string
    peerDeviceId: string
    value: unknown
    now: string
  },
): void {
  db.prepare(
    `INSERT INTO entity_field_snapshots (entity_type, entity_id, field, peer_device_id, base_value, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (entity_type, entity_id, field, peer_device_id)
     DO UPDATE SET base_value = excluded.base_value, updated_at = excluded.updated_at`,
  ).run(
    input.entityType,
    input.entityId,
    input.field,
    input.peerDeviceId,
    input.value === undefined || input.value === null ? null : JSON.stringify(input.value),
    input.now,
  )
}

/** 本机是否有「快照之后又改过」的字段（用于软删除的实体级冲突判定）。 */
export function hasLocalDivergence(
  db: DatabaseSync,
  input: { entityType: ChangeEntityType; entityId: string; peerDeviceId: string; excludeField?: string },
): boolean {
  if (!isSyncedEntityType(input.entityType)) return false
  const rows = db
    .prepare(
      `SELECT field, base_value FROM entity_field_snapshots
       WHERE entity_type = ? AND entity_id = ? AND peer_device_id = ?`,
    )
    .all(input.entityType, input.entityId, input.peerDeviceId) as Array<{ field: string; base_value: string | null }>

  return rows.some((row) => {
    if (row.field === input.excludeField) return false
    const current = readEntityValue(db, input.entityType as 'product' | 'asset', input.entityId, row.field)
    if (current === undefined) return false
    const base = parseJson(row.base_value)
    const comparable = row.field === 'category_params'
    return !sameMergeValue(row.field, comparable ? canonicalizeSyncValue(base) : base, comparable ? canonicalizeSyncValue(current) : current)
  })
}
