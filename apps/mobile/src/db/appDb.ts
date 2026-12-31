import { openCapacitorDb } from './capacitorDb'
import { initSchema } from './schema'
import type { MobileDb } from './sqlite'

let cached: Promise<MobileDb> | null = null

/**
 * 应用内单例：打开 `@capacitor-community/sqlite` 连接并保证 `user_version=3`
 * （与桌面同一份 `packages/core/src/db/schema.sql`）。测试不走这里，直接构造内存库。
 */
export function getAppDb(): Promise<MobileDb> {
  if (!cached) {
    cached = (async () => {
      const db = await openCapacitorDb()
      await initSchema(db)
      return db
    })().catch((error: unknown) => {
      cached = null
      throw error
    })
  }
  return cached
}
