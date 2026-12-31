import schemaSql from '@allegro/core/db/schema.sql?raw'

import type { MobileDb } from './sqlite'

/** 与桌面 `packages/core/src/db/schema.sql` 同一个 `user_version`，移动端不另立 DDL。 */
export const SCHEMA_USER_VERSION = 3

export async function readUserVersion(db: MobileDb): Promise<number> {
  const rows = await db.query('PRAGMA user_version')
  return Number(rows[0]?.user_version ?? 0)
}

/**
 * 首次启动建库：空库执行 `schema.sql` 并写 `user_version=3`；
 * 已建库（>=3）直接复用。中间版本不做迁移（移动端尚未发布过旧版本），显式报错避免半成品库。
 */
export async function initSchema(db: MobileDb): Promise<number> {
  const current = await readUserVersion(db)
  if (current >= SCHEMA_USER_VERSION) return current
  if (current > 0) throw new Error(`移动端库版本 ${current} 过旧，需重装应用（期望 ${SCHEMA_USER_VERSION}）`)

  await db.execute(schemaSql)
  await db.execute(`PRAGMA user_version = ${SCHEMA_USER_VERSION}`)
  return SCHEMA_USER_VERSION
}

export { schemaSql }
