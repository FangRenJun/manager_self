import type { DatabaseSync } from 'node:sqlite'

import schemaSql from '../../../../packages/core/src/db/schema.sql?raw'
import migration0002 from '../../../../packages/core/src/db/migrations/0002_listing_settings.sql?raw'
import migration0003 from '../../../../packages/core/src/db/migrations/0003_products_category_nullable.sql?raw'

export const SCHEMA_VERSION = 3

export type DdlState = 'applied' | 'migrated' | 'skipped'

/** 增量迁移：`user_version` 从 1 起逐条执行；0 直接跑完整 `schema.sql`。 */
const MIGRATIONS: Array<{ version: number; sql: string }> = [
  { version: 2, sql: migration0002 },
  { version: 3, sql: migration0003 },
]

/**
 * `user_version === 0` 跑完整 DDL；`0 < user_version < SCHEMA_VERSION` 执行增量迁移。
 * 整体包在单事务里，任一步失败回滚且不改版本号；版本已是最新则跳过。
 *
 * 迁移涉及整表重建（`DROP TABLE`/`RENAME`），执行期间临时关闭外键（该 PRAGMA 只能在事务外切换），
 * 提交前用 `PRAGMA foreign_key_check` 自检，结束后恢复连接原有设置。
 */
export function applyDdl(db: DatabaseSync): DdlState {
  const current = Number(readUserVersion(db))
  if (current === SCHEMA_VERSION) return 'skipped'
  if (current > SCHEMA_VERSION) {
    throw new Error(`不支持的 schema_version: ${current}（程序支持 ${SCHEMA_VERSION}）`)
  }

  const foreignKeysOn = readForeignKeys(db)
  if (current !== 0 && foreignKeysOn) db.exec('PRAGMA foreign_keys = OFF')

  db.exec('BEGIN')
  try {
    if (current === 0) {
      db.exec(schemaSql)
    } else {
      for (const migration of MIGRATIONS) {
        if (migration.version <= current) continue
        db.exec(migration.sql)
      }
      assertForeignKeysIntact(db)
    }
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    db.exec('COMMIT')
    if (current !== 0 && foreignKeysOn) db.exec('PRAGMA foreign_keys = ON')
  } catch (error) {
    db.exec('ROLLBACK')
    if (current !== 0 && foreignKeysOn) db.exec('PRAGMA foreign_keys = ON')
    throw error
  }
  return current === 0 ? 'applied' : 'migrated'
}

function readForeignKeys(db: DatabaseSync): boolean {
  const row = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number }
  return Number(row.foreign_keys ?? 0) === 1
}

function assertForeignKeysIntact(db: DatabaseSync): void {
  const violations = db.prepare('PRAGMA foreign_key_check').all()
  if (violations.length > 0) {
    throw new Error(`迁移后外键校验失败：${JSON.stringify(violations.slice(0, 3))}`)
  }
}

export function readUserVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version?: number }
  return Number(row.user_version ?? 0)
}

/** 统计业务表数量（排除 SQLite 内部表）。 */
export function countTables(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .get() as { count: number }
  return Number(row.count ?? 0)
}
