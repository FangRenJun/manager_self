import type { ConflictLog } from '@allegro/core/web'

import type { MobileDb } from '../db/sqlite'

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function encodeJson(value: unknown): string | null {
  if (value === undefined || value === null) return null
  return JSON.stringify(value)
}

export function mapConflictRow(row: Record<string, unknown>): ConflictLog {
  return {
    conflict_id: String(row.conflict_id),
    entity_type: row.entity_type as ConflictLog['entity_type'],
    entity_id: String(row.entity_id),
    field: String(row.field),
    base_value: parseJson(row.base_value),
    local_value: parseJson(row.local_value),
    remote_value: parseJson(row.remote_value),
    local_changed_at: (row.local_changed_at as string | null) ?? null,
    remote_changed_at: (row.remote_changed_at as string | null) ?? null,
    local_device_id: String(row.local_device_id),
    remote_device_id: String(row.remote_device_id),
    local_seq: row.local_seq === null || row.local_seq === undefined ? null : Number(row.local_seq),
    remote_seq: row.remote_seq === null || row.remote_seq === undefined ? null : Number(row.remote_seq),
    status: row.status as ConflictLog['status'],
    resolution: (row.resolution as ConflictLog['resolution']) ?? null,
    resolved_value: parseJson(row.resolved_value),
    resolved_at: (row.resolved_at as string | null) ?? null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

/**
 * `ux_conflict_unresolved` 是部分唯一索引，SQLite 不支持对其直接 `ON CONFLICT`，
 * 因此先按键查未解决行，存在则刷新远端值，否则插入（与桌面 `conflictStore` 同口径）。
 */
export async function persistConflict(db: MobileDb, conflict: ConflictLog): Promise<void> {
  const existing = await db.query(
    `SELECT conflict_id FROM conflict_logs
     WHERE entity_type = ? AND entity_id = ? AND field = ?
       AND local_device_id = ? AND remote_device_id = ? AND status = 'unresolved'`,
    [
      conflict.entity_type,
      conflict.entity_id,
      conflict.field,
      conflict.local_device_id,
      conflict.remote_device_id,
    ],
  )

  if (existing[0]) {
    await db.run(
      `UPDATE conflict_logs SET remote_value = ?, remote_seq = ?, remote_changed_at = ?, updated_at = ?
       WHERE conflict_id = ?`,
      [
        encodeJson(conflict.remote_value),
        conflict.remote_seq,
        conflict.remote_changed_at,
        conflict.updated_at,
        existing[0].conflict_id,
      ],
    )
    return
  }

  await db.run(
    `INSERT INTO conflict_logs
      (conflict_id, entity_type, entity_id, field, base_value, local_value, remote_value,
       local_changed_at, remote_changed_at, local_device_id, remote_device_id, local_seq, remote_seq,
       status, resolution, resolved_value, resolved_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unresolved', NULL, NULL, NULL, ?, ?)`,
    [
      conflict.conflict_id,
      conflict.entity_type,
      conflict.entity_id,
      conflict.field,
      encodeJson(conflict.base_value),
      encodeJson(conflict.local_value),
      encodeJson(conflict.remote_value),
      conflict.local_changed_at,
      conflict.remote_changed_at,
      conflict.local_device_id,
      conflict.remote_device_id,
      conflict.local_seq,
      conflict.remote_seq,
      conflict.created_at,
      conflict.updated_at,
    ],
  )
}

export async function readConflict(db: MobileDb, conflictId: string): Promise<ConflictLog | null> {
  const rows = await db.query('SELECT * FROM conflict_logs WHERE conflict_id = ?', [conflictId])
  return rows[0] ? mapConflictRow(rows[0]) : null
}

export async function listConflicts(db: MobileDb, status?: ConflictLog['status']): Promise<ConflictLog[]> {
  const rows = await db.query(
    status
      ? 'SELECT * FROM conflict_logs WHERE status = ? ORDER BY created_at DESC'
      : 'SELECT * FROM conflict_logs ORDER BY created_at DESC',
    status ? [status] : [],
  )
  return rows.map(mapConflictRow)
}

export async function countUnresolvedConflicts(db: MobileDb): Promise<number> {
  const rows = await db.query("SELECT COUNT(*) AS total FROM conflict_logs WHERE status = 'unresolved'")
  return Number(rows[0]?.total ?? 0)
}

export async function markConflictResolved(db: MobileDb, conflict: ConflictLog): Promise<void> {
  await db.run(
    `UPDATE conflict_logs SET status = ?, resolution = ?, resolved_value = ?, resolved_at = ?, updated_at = ?
     WHERE conflict_id = ?`,
    [
      conflict.status,
      conflict.resolution,
      encodeJson(conflict.resolved_value),
      conflict.resolved_at,
      conflict.updated_at,
      conflict.conflict_id,
    ],
  )
}
