import { CapacitorSQLite, SQLiteConnection } from '@capacitor-community/sqlite'

import type { MobileDb, RunResult } from './sqlite'

/** 只声明用到的结构，避免跟着插件的完整类型版本漂移。 */
interface NativeConnection {
  open(): Promise<unknown>
  close(): Promise<unknown>
  execute(sql: string): Promise<{ changes?: { changes?: number; lastId?: number } }>
  query(sql: string, values?: unknown[]): Promise<{ values?: Array<Record<string, unknown>> }>
  run(sql: string, values?: unknown[]): Promise<{ changes?: { changes?: number; lastId?: number } }>
  beginTransaction(): Promise<unknown>
  commitTransaction(): Promise<unknown>
  rollbackTransaction(): Promise<unknown>
}

export const MOBILE_DATABASE_NAME = 'allegro_mobile'

function toRunResult(result: { changes?: { changes?: number; lastId?: number } }): RunResult {
  return { changes: Number(result.changes?.changes ?? 0), lastId: Number(result.changes?.lastId ?? 0) }
}

/** `@capacitor-community/sqlite` 适配成 `MobileDb`。 */
export async function openCapacitorDb(name = MOBILE_DATABASE_NAME): Promise<MobileDb> {
  const connection = new SQLiteConnection(CapacitorSQLite)
  const created = await connection.createConnection(name, false, 'no-encryption', 1, false)
  const native = created as unknown as NativeConnection
  await native.open()

  return {
    async execute(sql: string): Promise<void> {
      await native.execute(sql)
    },
    async query(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]> {
      const result = await native.query(sql, params ?? [])
      return result.values ?? []
    },
    async run(sql: string, params?: unknown[]): Promise<RunResult> {
      return toRunResult(await native.run(sql, params ?? []))
    },
    async transaction<T>(work: () => Promise<T>): Promise<T> {
      await native.beginTransaction()
      try {
        const result = await work()
        await native.commitTransaction()
        return result
      } catch (error) {
        await native.rollbackTransaction()
        throw error
      }
    },
  }
}
