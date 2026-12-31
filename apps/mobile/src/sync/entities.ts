import { SYNC_TABLES, decodeSyncValue, encodeSyncValue, sameMergeValue, syncFieldSpec } from '@allegro/core/web'
import type { ChangeEntityType, ChangeLog, SyncedEntityType } from '@allegro/core/web'

import { mapChangeLogRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'

/**
 * 字段白名单（`SYNC_FIELD_SPECS`）、值编解码与实体类型判定统一在 core `sync/field-specs.ts`，
 * 与桌面 `electron/sync/entitySync.ts` 共用同一份；本文件只保留 `MobileDb` 异步适配层。
 */
export type { SyncedEntityType }
export { canonicalizeSyncValue, hasSyncField, isSyncedEntityType } from '@allegro/core/web'

export async function readEntityRow(
  db: MobileDb,
  entityType: SyncedEntityType,
  entityId: string,
): Promise<Record<string, unknown> | null> {
  const { table, idColumn } = SYNC_TABLES[entityType]
  const rows = await db.query(`SELECT * FROM ${table} WHERE ${idColumn} = ?`, [entityId])
  return rows[0] ?? null
}

/** 读领域值（`price` 用 PLN、JSON 列解析、布尔列转 boolean），供合并比较使用。 */
export async function readEntityValue(
  db: MobileDb,
  entityType: SyncedEntityType,
  entityId: string,
  field: string,
): Promise<unknown> {
  const spec = syncFieldSpec(entityType, field)
  if (!spec) return undefined
  const row = await readEntityRow(db, entityType, entityId)
  if (!row) return undefined
  return decodeSyncValue(spec.kind, row[spec.column])
}

/** 写字段（白名单内的列），返回是否真的发生变化。 */
export async function applyEntityValue(
  db: MobileDb,
  entityType: SyncedEntityType,
  entityId: string,
  field: string,
  value: unknown,
  now: string,
): Promise<boolean> {
  const spec = syncFieldSpec(entityType, field)
  if (!spec) return false
  const current = await readEntityValue(db, entityType, entityId, field)
  if (sameMergeValue(field, current, value)) return false

  const { table, idColumn } = SYNC_TABLES[entityType]
  const extra = entityType === 'product' ? ', updated_at = ?' : ''
  const params: unknown[] = [encodeSyncValue(spec.kind, value)]
  if (entityType === 'product') params.push(now)
  params.push(entityId)
  await db.run(`UPDATE ${table} SET ${spec.column} = ?${extra} WHERE ${idColumn} = ?`, params)
  return true
}

export async function entityDeletedAt(
  db: MobileDb,
  entityType: SyncedEntityType,
  entityId: string,
): Promise<string | null> {
  const row = await readEntityRow(db, entityType, entityId)
  return (row?.deleted_at as string | null | undefined) ?? null
}

export async function findProductBySygnatura(
  db: MobileDb,
  sygnatura: string,
): Promise<{ product_id: string } | null> {
  const rows = await db.query('SELECT product_id FROM products WHERE sygnatura = ?', [sygnatura])
  return rows[0] ? { product_id: String(rows[0].product_id) } : null
}

/** 接收端按实体级 create 日志建最小行，后续字段日志再补齐。 */
export async function insertEntityFromCreate(
  db: MobileDb,
  input: { entityId: string; sygnatura: string; now: string },
): Promise<void> {
  await db.run(
    `INSERT INTO products
      (product_id, sygnatura, sygnatura_manual_override, name, brand, stock, category_params,
       product_status, created_at, updated_at)
     VALUES (?, ?, 0, ?, 'bez marki', 0, '{}', 'draft', ?, ?)`,
    [input.entityId, input.sygnatura, input.sygnatura, input.now, input.now],
  )
}

/** 该字段最近一条本机日志（用于冲突的 seq/时间元数据）。 */
export async function latestLocalLog(
  db: MobileDb,
  input: { entityType: ChangeEntityType; entityId: string; field: string; deviceId: string },
): Promise<ChangeLog | null> {
  const rows = await db.query(
    `SELECT * FROM change_logs
     WHERE entity_type = ? AND entity_id = ? AND field = ? AND device_id = ?
     ORDER BY seq DESC LIMIT 1`,
    [input.entityType, input.entityId, input.field, input.deviceId],
  )
  return rows[0] ? mapChangeLogRow(rows[0]) : null
}
