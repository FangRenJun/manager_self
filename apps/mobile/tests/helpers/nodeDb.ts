import { DatabaseSync } from 'node:sqlite'

import { initSchema } from '../../src/db/schema'
import type { MobileDb } from '../../src/db/sqlite'

export interface TestDb {
  db: MobileDb
  raw: DatabaseSync
  close(): void
}

/**
 * 测试用 `MobileDb`：用 Node 内置 `node:sqlite` 包一层异步接口，
 * 与生产 `@capacitor-community/sqlite` 适配层实现同一契约，业务代码不需要区分。
 */
export function createTestDb(): TestDb {
  const raw = new DatabaseSync(':memory:')
  raw.exec('PRAGMA foreign_keys = ON')

  const db: MobileDb = {
    async execute(sql: string): Promise<void> {
      raw.exec(sql)
    },
    async query(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
      return raw.prepare(sql).all(...(params as never[])) as Record<string, unknown>[]
    },
    async run(sql: string, params: unknown[] = []) {
      const result = raw.prepare(sql).run(...(params as never[]))
      return {
        changes: Number(result.changes ?? 0),
        lastId: Number(result.lastInsertRowid ?? 0),
      }
    },
    async transaction<T>(work: () => Promise<T>): Promise<T> {
      raw.exec('BEGIN')
      try {
        const result = await work()
        raw.exec('COMMIT')
        return result
      } catch (error) {
        raw.exec('ROLLBACK')
        throw error
      }
    },
  }

  return { db, raw, close: () => raw.close() }
}

/** 建库到 `user_version=3`（跑 `schema.sql`）。 */
export async function createReadyDb(): Promise<TestDb> {
  const created = createTestDb()
  await initSchema(created.db)
  return created
}
