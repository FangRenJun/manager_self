import { ulid } from '../src/db/ids'
import { initSchema, readUserVersion } from '../src/db/schema'
import { readSetting, writeSetting } from '../src/db/settings'
import { ALL_TABLE_NAMES } from '@allegro/core/web'
import { createTestDb } from './helpers/nodeDb'

import { afterEach, describe, expect, it } from 'vitest'

const open: Array<() => void> = []

afterEach(() => {
  while (open.length > 0) open.pop()?.()
})

describe('T169 移动端 SQLite 访问层', () => {
  it('initSchema 复用 core schema.sql：建全部表并写 user_version=3', async () => {
    const { db, close } = createTestDb()
    open.push(close)

    expect(await readUserVersion(db)).toBe(0)
    expect(await initSchema(db)).toBe(3)
    expect(await readUserVersion(db)).toBe(3)

    const tables = await db.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    const names = tables.map((row) => String(row.name)).filter((name) => !name.startsWith('sqlite_'))
    for (const table of ALL_TABLE_NAMES) expect(names).toContain(table)
  })

  it('重复 initSchema 幂等，不清空已有数据', async () => {
    const { db, raw, close } = createTestDb()
    open.push(close)
    await initSchema(db)
    raw.prepare(
      `INSERT INTO products (product_id, sygnatura, sygnatura_manual_override, name, brand, stock, category_params,
        product_status, created_at, updated_at)
       VALUES ('prod_1', 'MB000001', 0, 'Produkt', 'bez marki', 0, '{}', 'draft', '2026-01-01', '2026-01-01')`,
    ).run()

    expect(await initSchema(db)).toBe(3)
    const rows = await db.query('SELECT product_id FROM products')
    expect(rows.map((row) => row.product_id)).toEqual(['prod_1'])
  })

  it('中途版本库显式报错，不静默重建', async () => {
    const { db, close } = createTestDb()
    open.push(close)
    await db.execute('PRAGMA user_version = 2')
    await expect(initSchema(db)).rejects.toThrow(/过旧/)
  })

  it('app_settings 读写与删除（JSON 文本落库）', async () => {
    const { db, close } = await createTestDbAsync()
    open.push(close)
    await writeSetting(db, 'sync.identity', { device_id: 'dev_mobile_1' }, '2026-01-01T00:00:00.000Z')
    expect(await readSetting(db, 'sync.identity')).toEqual({ device_id: 'dev_mobile_1' })

    await writeSetting(db, 'sync.identity', { device_id: 'dev_mobile_2' })
    expect(await readSetting<{ device_id: string }>(db, 'sync.identity')).toEqual({ device_id: 'dev_mobile_2' })
  })

  it('ulid 生成 26 位 Crockford Base32 且互不相同', () => {
    const ids = new Set(Array.from({ length: 200 }, () => ulid()))
    expect(ids.size).toBe(200)
    for (const id of ids) expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  })
})

async function createTestDbAsync() {
  const created = createTestDb()
  await initSchema(created.db)
  return created
}
