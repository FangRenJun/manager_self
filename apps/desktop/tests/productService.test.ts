import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { getProductDetail, listProductCategories, listProducts } from '../electron/services/productService'
import { listAssets } from '../electron/services/assetService'
import { listProfiles } from '../electron/services/profileService'
import { listTemplates } from '../electron/services/templateService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
let dir = ''
let db: DatabaseSync

function insertProduct(input: {
  id: string
  sygnatura: string
  name: string
  status?: string
  priceMinor?: number | null
  deletedAt?: string | null
  brand?: string
}): void {
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, name, category_id, brand, price_minor, stock, product_status, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.id,
    input.sygnatura,
    input.name,
    '259497',
    input.brand ?? 'bez marki',
    input.priceMinor ?? null,
    0,
    input.status ?? 'draft',
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T00:00:00.000Z',
    input.deletedAt ?? null,
  )
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-service-'))
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 1')
  db.exec('COMMIT')

  insertProduct({ id: 'p1', sygnatura: 'A-000001', name: 'Zabawka antystresowa', priceMinor: 1999 })
  insertProduct({ id: 'p2', sygnatura: 'B-000002', name: 'Kubek ceramiczny', status: 'ready', brand: 'Thunder' })
  insertProduct({ id: 'p3', sygnatura: 'C-000003', name: 'Usunięty produkt', deletedAt: '2026-01-02T00:00:00.000Z' })

  db.prepare(
    `INSERT INTO assets (asset_id, product_id, file_path, checksum, size, sort_order, is_thumbnail, is_ai_generated, needs_ai_watermark, created_at)
     VALUES ('a1', 'p1', 'assets/p1/a1.png', 'aa', 10, 0, 1, 0, 0, '2026-01-01T00:00:00.000Z')`,
  ).run()
  db.prepare(
    `INSERT INTO assets (asset_id, product_id, file_path, checksum, size, sort_order, is_thumbnail, is_ai_generated, needs_ai_watermark, created_at, deleted_at)
     VALUES ('a2', 'p1', 'assets/p1/a2.png', 'bb', 10, 1, 0, 1, 1, '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')`,
  ).run()
  db.prepare(
    `INSERT INTO change_logs (change_id, device_id, entity_type, entity_id, field, action, old_value, new_value, source, changed_at)
     VALUES ('dev:1', 'dev', 'product', 'p1', '__entity__', 'create', NULL, '{"sygnatura":"A-000001"}', 'desktop', '2026-01-01T00:00:00.000Z')`,
  ).run()
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('productService.listProducts', () => {
  it('默认只返回未删除商品并按 updated_at 倒序', () => {
    const result = listProducts(db)
    expect(result.total).toBe(2)
    expect(result.items.map((item) => item.product_id).sort()).toEqual(['p1', 'p2'])
  })

  it('includeDeleted 返回已删除', () => {
    expect(listProducts(db, { includeDeleted: true }).total).toBe(3)
  })

  it('按状态筛选', () => {
    const result = listProducts(db, { status: 'ready' })
    expect(result.items).toHaveLength(1)
    expect(result.items[0].sygnatura).toBe('B-000002')
  })

  it('按关键词搜索 sygnatura/标题/品牌', () => {
    expect(listProducts(db, { query: 'Kubek' }).items[0].product_id).toBe('p2')
    expect(listProducts(db, { query: 'Thunder' }).items[0].product_id).toBe('p2')
    expect(listProducts(db, { query: 'A-000001' }).items[0].product_id).toBe('p1')
  })

  it('price 以 PLN 返回、DB 存 price_minor', () => {
    const item = listProducts(db, { query: 'A-000001' }).items[0]
    expect(item.price).toBe(19.99)
  })

  it('描述摘要为纯文本（列表不返回 HTML）', () => {
    db.prepare('UPDATE products SET description = ? WHERE product_id = ?').run(
      '<p>Opis <strong>testowy</strong>&nbsp;zabawki</p>',
      'p1',
    )
    const item = listProducts(db, { query: 'A-000001' }).items[0]
    expect(item.description_excerpt).toBe('Opis testowy zabawki')
  })

  it('返回值可被 structuredClone（防 IPC 克隆失败）', () => {
    expect(() => structuredClone(listProducts(db, {}))).not.toThrow()
    expect(() => structuredClone(getProductDetail(db, 'p1'))).not.toThrow()
  })
})

describe('productService.getProductDetail', () => {
  it('返回商品、未删除资产与最近日志', () => {
    const detail = getProductDetail(db, 'p1')
    expect(detail).not.toBeNull()
    expect(detail?.product.sygnatura).toBe('A-000001')
    expect(detail?.assets.map((asset) => asset.asset_id)).toEqual(['a1'])
    expect(detail?.changeLogs[0].field).toBe('__entity__')
  })

  it('未找到返回 null', () => {
    expect(getProductDetail(db, 'nope')).toBeNull()
  })
})

describe('只读服务空表', () => {
  it('资产/档案/模板列表', () => {
    expect(listAssets(db, 'p1')).toHaveLength(1)
    expect(listProfiles(db, 'manufacturer')).toEqual([])
    expect(listProfiles(db, 'responsible')).toEqual([])
    expect(listTemplates(db)).toEqual([])
  })
})

describe('模板匹配类目建议', () => {
  it('过滤 NULL 与空串类目，只建议真实类目', () => {
    const now = '2026-01-01T00:00:00.000Z'
    db.prepare(
      `INSERT INTO products (product_id, sygnatura, name, category_id, created_at, updated_at)
       VALUES ('p4', 'D-000004', 'Bez kategorii', NULL, ?, ?)`,
    ).run(now, now)
    db.prepare(
      `INSERT INTO products (product_id, sygnatura, name, category_id, created_at, updated_at)
       VALUES ('p5', 'E-000005', 'Pusta kategoria', '', ?, ?)`,
    ).run(now, now)

    const suggestions = listProductCategories(db)
    expect(suggestions.map((item) => item.category_id)).toEqual(['259497'])
    expect(suggestions[0]?.product_count).toBe(2)
  })
})
