import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it } from 'vitest'

import { SCHEMA_VERSION, applyDdl, readUserVersion } from '../electron/db/ddl'

const INIT_SQL = readFileSync(join(__dirname, '../../../packages/core/src/db/migrations/0001_init.sql'), 'utf8')
const MIGRATION_0002 = readFileSync(
  join(__dirname, '../../../packages/core/src/db/migrations/0002_listing_settings.sql'),
  'utf8',
)

let dir = ''

function dbPath(): string {
  dir = mkdtempSync(join(tmpdir(), 'allegro-ddl-'))
  return join(dir, 'allegro.sqlite')
}

function columnsOf(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((row) => row.name)
}

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

describe('A1 DDL 迁移 0002_listing_settings', () => {
  it('把 user_version=1 的库迁移到 2 并新增 listing_settings 列', () => {
    const path = dbPath()
    const v1 = new DatabaseSync(path)
    v1.exec('PRAGMA foreign_keys = ON')
    v1.exec(INIT_SQL)
    v1.exec('PRAGMA user_version = 1')
    expect(readUserVersion(v1)).toBe(1)
    expect(columnsOf(v1, 'products')).not.toContain('listing_settings')

    const state = applyDdl(v1)
    expect(state).toBe('migrated')
    expect(readUserVersion(v1)).toBe(SCHEMA_VERSION)
    expect(SCHEMA_VERSION).toBe(3)
    expect(columnsOf(v1, 'products')).toContain('listing_settings')
    v1.close()
  })

  it('重启后 user_version 仍为 3 且 DDL 不重跑', () => {
    const path = dbPath()
    const first = new DatabaseSync(path)
    first.exec(INIT_SQL)
    first.exec('PRAGMA user_version = 1')
    expect(applyDdl(first)).toBe('migrated')
    first.close()

    const reopened = new DatabaseSync(path)
    expect(readUserVersion(reopened)).toBe(3)
    expect(applyDdl(reopened)).toBe('skipped')
    expect(readUserVersion(reopened)).toBe(3)
    const columns = columnsOf(reopened, 'products')
    expect(columns.filter((name) => name === 'listing_settings')).toHaveLength(1)
    reopened.close()
  })

  it('全新库一次到位，且 listing_settings 只接受合法 JSON', () => {
    const path = dbPath()
    const db = new DatabaseSync(path)
    expect(applyDdl(db)).toBe('applied')
    expect(readUserVersion(db)).toBe(3)
    expect(columnsOf(db, 'products')).toContain('listing_settings')

    const insert = (id: string, json: string | null) =>
      db
        .prepare(
          `INSERT INTO products (product_id, sygnatura, name, category_id, listing_settings, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, `A-${id}`, 'Zabawka', '259497', json, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')

    insert('p1', JSON.stringify({ delivery_method: 'courier' }))
    insert('p2', null)
    expect(() => insert('p3', 'not json')).toThrow()
    db.close()
  })
})

const NOW = '2026-01-01T00:00:00.000Z'

/** 构造 v2 库：0001 + 0002，含商品、资产与变更日志。 */
function makeV2(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(INIT_SQL)
  db.exec(MIGRATION_0002)
  db.exec('PRAGMA user_version = 2')
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, name, category_id, category_path, price_minor, stock, listing_settings,
       category_params, product_status, created_at, updated_at)
     VALUES ('p1', 'A-000001', 'Zabawka', '259497', 'Dziecko - Zabawki', 1999, 3, ?, '{}', 'ready', ?, ?)`,
  ).run(JSON.stringify({ delivery_method: 'courier' }), NOW, NOW)
  db.prepare(
    `INSERT INTO assets (asset_id, product_id, file_path, checksum, size, sort_order, is_thumbnail,
                         is_ai_generated, needs_ai_watermark, created_at)
     VALUES ('a1', 'p1', 'assets/p1/a1.png', 'aa', 10, 0, 1, 0, 0, ?)`,
  ).run(NOW)
  db.prepare(
    `INSERT INTO change_logs (change_id, device_id, entity_type, entity_id, field, action, old_value, new_value, source, changed_at)
     VALUES ('dev:1', 'dev', 'product', 'p1', '__entity__', 'create', NULL, '{"sygnatura":"A-000001"}', 'desktop', ?)`,
  ).run(NOW)
  return db
}

function notNullOf(db: DatabaseSync, table: string, column: string): number | undefined {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; notnull: number }>
  return rows.find((row) => row.name === column)?.notnull
}

describe('0003 products.category_id 可空（整表重建）', () => {
  it('v2 → v3：数据/资产/约束保留，category_id 可空', () => {
    const db = makeV2(dbPath())
    expect(readUserVersion(db)).toBe(2)

    expect(applyDdl(db)).toBe('migrated')
    expect(readUserVersion(db)).toBe(3)
    expect(notNullOf(db, 'products', 'category_id')).toBe(0)

    const product = db.prepare('SELECT * FROM products WHERE product_id = ?').get('p1') as Record<string, unknown>
    expect(product.name).toBe('Zabawka')
    expect(product.category_id).toBe('259497')
    expect(product.category_path).toBe('Dziecko - Zabawki')
    expect(Number(product.price_minor)).toBe(1999)
    expect(Number(product.stock)).toBe(3)
    expect(product.listing_settings).toBe(JSON.stringify({ delivery_method: 'courier' }))

    const count = (table: string) =>
      Number((db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count)
    expect(count('assets')).toBe(1)
    expect(count('change_logs')).toBe(1)
    expect(db.prepare('PRAGMA foreign_key_check').all()).toHaveLength(0)
    expect(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_products_category'").get(),
    ).toBeTruthy()

    // 可空生效
    db.prepare(
      `INSERT INTO products (product_id, sygnatura, name, category_id, created_at, updated_at)
       VALUES ('p2', 'B-000002', 'Bez kategorii', NULL, ?, ?)`,
    ).run(NOW, NOW)
    expect((db.prepare('SELECT category_id FROM products WHERE product_id = ?').get('p2') as { category_id: unknown }).category_id).toBeNull()

    // 约束未丢：sygnatura 唯一 + price_minor > 0
    expect(() =>
      db
        .prepare(
          `INSERT INTO products (product_id, sygnatura, name, created_at, updated_at)
           VALUES ('p3', 'A-000001', 'Duplikat', ?, ?)`,
        )
        .run(NOW, NOW),
    ).toThrow()
    expect(() =>
      db
        .prepare(
          `INSERT INTO products (product_id, sygnatura, name, price_minor, created_at, updated_at)
           VALUES ('p4', 'C-000003', 'Zla cena', 0, ?, ?)`,
        )
        .run(NOW, NOW),
    ).toThrow()

    db.close()
  })

  it('重启后 user_version 仍为 3，不重复迁移', () => {
    const path = dbPath()
    const first = makeV2(path)
    expect(applyDdl(first)).toBe('migrated')
    first.close()

    const reopened = new DatabaseSync(path)
    expect(readUserVersion(reopened)).toBe(3)
    expect(applyDdl(reopened)).toBe('skipped')
    expect(notNullOf(reopened, 'products', 'category_id')).toBe(0)
    reopened.close()
  })

  it('全新库 category_id 可空', () => {
    const db = new DatabaseSync(dbPath())
    expect(applyDdl(db)).toBe('applied')
    expect(notNullOf(db, 'products', 'category_id')).toBe(0)

    db.prepare(
      `INSERT INTO products (product_id, sygnatura, name, created_at, updated_at)
       VALUES ('p1', 'A-000001', 'Bez kategorii', ?, ?)`,
    ).run(NOW, NOW)
    const row = db.prepare('SELECT category_id FROM products WHERE product_id = ?').get('p1') as {
      category_id: unknown
    }
    expect(row.category_id).toBeNull()
    db.close()
  })
})
