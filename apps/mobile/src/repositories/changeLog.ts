import type { ChangeLog } from '@allegro/core/web'

import { mapChangeLogRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'

export interface FieldChangeInput {
  entity_type: ChangeLog['entity_type']
  entity_id: string
  field: string
  action: ChangeLog['action']
  old_value: unknown
  new_value: unknown
  device_id: string
  source: ChangeLog['source']
  changed_at: string
}

/**
 * 写 `change_logs`：`seq` 由本机自增（跨设备不比较），`change_id` 用 `设备:seq` 与桌面同构。
 * 移动端本机编辑 `source='mobile'`，合并远端改动 `source='remote'`（02 §4 枚举）。
 */
export async function logFieldChange(db: MobileDb, input: FieldChangeInput): Promise<ChangeLog> {
  const rows = await db.query('SELECT COALESCE(MAX(seq), 0) AS seq FROM change_logs')
  const seq = Number(rows[0]?.seq ?? 0) + 1
  const changeId = `${input.device_id}:${seq}`

  await db.run(
    `INSERT INTO change_logs
      (change_id, seq, device_id, entity_type, entity_id, field, action, old_value, new_value, source, changed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      changeId,
      seq,
      input.device_id,
      input.entity_type,
      input.entity_id,
      input.field,
      input.action,
      input.old_value === null || input.old_value === undefined ? null : JSON.stringify(input.old_value),
      input.new_value === null || input.new_value === undefined ? null : JSON.stringify(input.new_value),
      input.source,
      input.changed_at,
    ],
  )

  return {
    change_id: changeId,
    seq,
    device_id: input.device_id,
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    field: input.field,
    action: input.action,
    old_value: input.old_value ?? null,
    new_value: input.new_value ?? null,
    source: input.source,
    changed_at: input.changed_at,
  }
}

export async function listRecentChanges(db: MobileDb, entityId: string, limit = 20): Promise<ChangeLog[]> {
  const rows = await db.query('SELECT * FROM change_logs WHERE entity_id = ? ORDER BY seq DESC LIMIT ?', [
    entityId,
    limit,
  ])
  return rows.map(mapChangeLogRow)
}
