import type { DatabaseSync } from 'node:sqlite'

import type { ConflictLog } from '@allegro/core'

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
 * 因此先按键查询未解决行，存在则刷新远端值，否则插入。
 */
export function persistConflict(db: DatabaseSync, conflict: ConflictLog): void {
  const existing = db
    .prepare(
      `SELECT conflict_id FROM conflict_logs
       WHERE entity_type = ? AND entity_id = ? AND field = ?
         AND local_device_id = ? AND remote_device_id = ? AND status = 'unresolved'`,
    )
    .get(
      conflict.entity_type,
      conflict.entity_id,
      conflict.field,
      conflict.local_device_id,
      conflict.remote_device_id,
    ) as { conflict_id: string } | undefined

  if (existing) {
    db.prepare(
      `UPDATE conflict_logs SET remote_value = ?, remote_seq = ?, remote_changed_at = ?, updated_at = ?
       WHERE conflict_id = ?`,
    ).run(
      encodeJson(conflict.remote_value),
      conflict.remote_seq,
      conflict.remote_changed_at,
      conflict.updated_at,
      existing.conflict_id,
    )
    return
  }

  db.prepare(
    `INSERT INTO conflict_logs
      (conflict_id, entity_type, entity_id, field, base_value, local_value, remote_value,
       local_changed_at, remote_changed_at, local_device_id, remote_device_id, local_seq, remote_seq,
       status, resolution, resolved_value, resolved_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unresolved', NULL, NULL, NULL, ?, ?)`,
  ).run(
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
  )
}

export function readConflict(db: DatabaseSync, conflictId: string): ConflictLog | null {
  const row = db.prepare('SELECT * FROM conflict_logs WHERE conflict_id = ?').get(conflictId) as
    | Record<string, unknown>
    | undefined
  return row ? mapConflictRow(row) : null
}

export function listConflicts(db: DatabaseSync, status?: ConflictLog['status']): ConflictLog[] {
  const rows = (
    status
      ? db.prepare('SELECT * FROM conflict_logs WHERE status = ? ORDER BY created_at DESC').all(status)
      : db.prepare('SELECT * FROM conflict_logs ORDER BY created_at DESC').all()
  ) as Array<Record<string, unknown>>
  return rows.map(mapConflictRow)
}

export function countUnresolvedConflicts(db: DatabaseSync): number {
  const row = db.prepare("SELECT COUNT(*) AS total FROM conflict_logs WHERE status = 'unresolved'").get() as {
    total: number
  }
  return Number(row.total)
}

export function markConflictResolved(db: DatabaseSync, conflict: ConflictLog): void {
  db.prepare(
    `UPDATE conflict_logs SET status = ?, resolution = ?, resolved_value = ?, resolved_at = ?, updated_at = ?
     WHERE conflict_id = ?`,
  ).run(
    conflict.status,
    conflict.resolution,
    encodeJson(conflict.resolved_value),
    conflict.resolved_at,
    conflict.updated_at,
    conflict.conflict_id,
  )
}
