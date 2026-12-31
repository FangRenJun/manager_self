import type { DatabaseSync } from 'node:sqlite'

import type { ChangeLog } from '@allegro/core'

export function nextSeq(db: DatabaseSync): number {
  const row = db.prepare('SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM change_logs').get() as { seq: number }
  return Number(row.seq)
}

export function insertChangeLog(db: DatabaseSync, log: ChangeLog): void {
  db.prepare(
    `INSERT INTO change_logs
      (change_id, seq, device_id, entity_type, entity_id, field, action, old_value, new_value, source, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    log.change_id,
    log.seq,
    log.device_id,
    log.entity_type,
    log.entity_id,
    log.field,
    log.action,
    log.old_value === null || log.old_value === undefined ? null : JSON.stringify(log.old_value),
    log.new_value === null || log.new_value === undefined ? null : JSON.stringify(log.new_value),
    log.source,
    log.changed_at,
  )
}

export function logFieldChange(
  db: DatabaseSync,
  input: {
    entity_type: ChangeLog['entity_type']
    entity_id: string
    field: string
    action: ChangeLog['action']
    old_value: unknown
    new_value: unknown
    device_id: string
    source: ChangeLog['source']
    changed_at: string
  },
): void {
  const seq = nextSeq(db)
  insertChangeLog(db, {
    change_id: `${input.device_id}:${seq}`,
    seq,
    device_id: input.device_id,
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    field: input.field,
    action: input.action,
    old_value: input.old_value,
    new_value: input.new_value,
    source: input.source,
    changed_at: input.changed_at,
  })
}
