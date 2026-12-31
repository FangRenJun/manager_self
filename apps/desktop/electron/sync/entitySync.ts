import type { DatabaseSync } from 'node:sqlite'

import { SYNC_TABLES, decodeSyncValue, encodeSyncValue, sameMergeValue, syncFieldSpec } from '@allegro/core'
import type { ChangeEntityType, ChangeLog, SyncedEntityType } from '@allegro/core'

import { mapChangeLogRow } from '../services/types'

/**
 * 字段白名单（`SYNC_FIELD_SPECS`）、值编解码与实体类型判定统一在 core `sync/field-specs.ts`，
 * 与移动端 `src/sync/entities.ts` 共用同一份；本文件只保留 `DatabaseSync` 适配层。
 */
export type { SyncedEntityType }
export { canonicalizeSyncValue, hasSyncField, isSyncedEntityType, syncFieldNames } from '@allegro/core'

export function readEntityRow(
  db: DatabaseSync,
  entityType: SyncedEntityType,
  entityId: string,
): Record<string, unknown> | null {
  const { table, idColumn } = SYNC_TABLES[entityType]
  const row = db.prepare(`SELECT * FROM ${table} WHERE ${idColumn} = ?`).get(entityId) as
    | Record<string, unknown>
    | undefined
  return row ?? null
}

/** 读领域值（`price` 用 PLN、JSON 列解析、布尔列转 boolean），供合并比较使用。 */
export function readEntityValue(
  db: DatabaseSync,
  entityType: SyncedEntityType,
  entityId: string,
  field: string,
): unknown {
  const spec = syncFieldSpec(entityType, field)
  if (!spec) return undefined
  const row = readEntityRow(db, entityType, entityId)
  if (!row) return undefined
  return decodeSyncValue(spec.kind, row[spec.column])
}

/** 写字段（白名单内的列），返回是否真的发生变化。 */
export function applyEntityValue(
  db: DatabaseSync,
  entityType: SyncedEntityType,
  entityId: string,
  field: string,
  value: unknown,
  now: string,
): boolean {
  const spec = syncFieldSpec(entityType, field)
  if (!spec) return false
  const current = readEntityValue(db, entityType, entityId, field)
  if (sameMergeValue(field, current, value)) return false

  const { table, idColumn } = SYNC_TABLES[entityType]
  const extra = entityType === 'product' ? ', updated_at = ?' : ''
  const params: unknown[] = [encodeSyncValue(spec.kind, value)]
  if (entityType === 'product') params.push(now)
  params.push(entityId)
  db.prepare(`UPDATE ${table} SET ${spec.column} = ?${extra} WHERE ${idColumn} = ?`).run(...(params as never[]))
  return true
}

export function entityDeletedAt(db: DatabaseSync, entityType: SyncedEntityType, entityId: string): string | null {
  const row = readEntityRow(db, entityType, entityId)
  return (row?.deleted_at as string | null | undefined) ?? null
}

export function findProductBySygnatura(db: DatabaseSync, sygnatura: string): { product_id: string } | null {
  const row = db.prepare('SELECT product_id FROM products WHERE sygnatura = ?').get(sygnatura) as
    | { product_id: string }
    | undefined
  return row ?? null
}

/** 接收端按实体级 create 日志建最小行，后续字段日志再补齐。 */
export function insertEntityFromCreate(
  db: DatabaseSync,
  input: { entityId: string; sygnatura: string; now: string },
): void {
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, sygnatura_manual_override, name, brand, stock, category_params,
       product_status, created_at, updated_at)
     VALUES (?, ?, 0, ?, 'bez marki', 0, '{}', 'draft', ?, ?)`,
  ).run(input.entityId, input.sygnatura, input.sygnatura, input.now, input.now)
}

/** 该字段最近一条本机日志（用于冲突的 seq/时间元数据）。 */
export function latestLocalLog(
  db: DatabaseSync,
  input: { entityType: ChangeEntityType; entityId: string; field: string; deviceId: string },
): ChangeLog | null {
  const row = db
    .prepare(
      `SELECT * FROM change_logs
       WHERE entity_type = ? AND entity_id = ? AND field = ? AND device_id = ?
       ORDER BY seq DESC LIMIT 1`,
    )
    .get(input.entityType, input.entityId, input.field, input.deviceId) as Record<string, unknown> | undefined
  return row ? mapChangeLogRow(row) : null
}
