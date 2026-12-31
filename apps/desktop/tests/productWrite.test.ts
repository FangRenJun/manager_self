import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  confirmSafetyInfo,
  createProduct,
  createSygnaturaPort,
  restoreProduct,
  setStatus,
  softDeleteProduct,
  updateProduct,
} from '../electron/services/productWriteService'
import { allocateSygnatura } from '@allegro/core'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
let dir = ''
let db: DatabaseSync

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-write-'))
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 1')
  db.exec('COMMIT')
  const now = '2026-01-01T00:00:00.000Z'
  db.prepare(
    `INSERT INTO manufacturer_profiles (profile_id, name, created_at, updated_at) VALUES ('m1', 'Producent', ?, ?)`,
  ).run(now, now)
  db.prepare(
    `INSERT INTO responsible_person_profiles (profile_id, name, created_at, updated_at) VALUES ('r1', 'Osoba', ?, ?)`,
  ).run(now, now)
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

describe('createProduct', () => {
  it('省略 sygnatura 走 global 计数器并写实体级 create 日志', async () => {
    const created = await createProduct(db, { name: 'Zabawka', category_id: '259497' }, 'dev')
    expect(created.sygnatura).toBe('000001')

    const product = db.prepare('SELECT * FROM products WHERE product_id = ?').get(created.productId) as Record<string, unknown>
    expect(Number(product.sygnatura_manual_override)).toBe(0)
    expect(Number(product.safety_info_confirmed)).toBe(0)

    const counter = db
      .prepare("SELECT current_seq FROM code_counters WHERE scope = 'global' AND template_id = ''")
      .get() as { current_seq: number }
    expect(Number(counter.current_seq)).toBe(1)

    const log = db
      .prepare("SELECT * FROM change_logs WHERE entity_id = ? AND field = '__entity__'")
      .get(created.productId) as Record<string, unknown>
    expect(log.action).toBe('create')
    expect(log.old_value).toBeNull()
    expect(JSON.parse(String(log.new_value))).toEqual({ sygnatura: '000001' })
  })

  it('连续自动编号递增', async () => {
    const created = await createProduct(db, { name: 'Kubek', category_id: '259497' }, 'dev')
    expect(created.sygnatura).toBe('000002')
  })

  it('手填 sygnatura 置 override 且不推进 counter', async () => {
    const before = Number(
      (db.prepare("SELECT current_seq FROM code_counters WHERE scope = 'global' AND template_id = ''").get() as {
        current_seq: number
      }).current_seq,
    )
    const created = await createProduct(db, { name: 'Ręczny', category_id: '259497', sygnatura: 'MANUAL-1' }, 'dev')
    expect(created.sygnatura).toBe('MANUAL-1')
    const product = db.prepare('SELECT sygnatura_manual_override FROM products WHERE product_id = ?').get(created.productId) as {
      sygnatura_manual_override: number
    }
    expect(Number(product.sygnatura_manual_override)).toBe(1)
    const after = Number(
      (db.prepare("SELECT current_seq FROM code_counters WHERE scope = 'global' AND template_id = ''").get() as {
        current_seq: number
      }).current_seq,
    )
    expect(after).toBe(before)
  })

  it('手填重复报 SYGNATURA_DUPLICATE', async () => {
    await expect(
      createProduct(db, { name: 'Duplikat', category_id: '259497', sygnatura: 'MANUAL-1' }, 'dev'),
    ).rejects.toMatchObject({ code: 'SYGNATURA_DUPLICATE' })
  })
})

describe('状态机与安全确认', () => {
  it('draft → exported 被拒绝', async () => {
    const created = await createProduct(db, { name: 'Status', category_id: '259497' }, 'dev')
    expect(() => setStatus(db, created.productId, 'exported', 'dev')).toThrowError(/不允许的状态迁移/)
  })

  it('未确认安全信息不能进入 ready', async () => {
    const created = await createProduct(db, { name: 'Safety', category_id: '259497' }, 'dev')
    try {
      setStatus(db, created.productId, 'ready', 'dev')
      throw new Error('应当失败')
    } catch (error) {
      expect((error as { code: string }).code).toBe('SAFETY_NOT_CONFIRMED')
    }
  })

  it('补全字段并确认后可进入 ready', async () => {
    const created = await createProduct(db, { name: 'Gotowy', category_id: '259497' }, 'dev')
    updateProduct(
      db,
      created.productId,
      {
        category_path: 'Dziecko - Zabawki',
        price: 19.99,
        gtin: '5901234123457',
        safety_info: 'Informacje',
        manufacturer_profile_id: 'm1',
        responsible_person_profile_id: 'r1',
      },
      'dev',
    )
    confirmSafetyInfo(db, created.productId, 'dev')

    const confirmedLog = db
      .prepare("SELECT * FROM change_logs WHERE entity_id = ? AND field = 'safety_info_confirmed'")
      .get(created.productId) as Record<string, unknown>
    expect(confirmedLog.action).toBe('update')

    setStatus(db, created.productId, 'ready', 'dev')
    const row = db.prepare('SELECT product_status FROM products WHERE product_id = ?').get(created.productId) as {
      product_status: string
    }
    expect(row.product_status).toBe('ready')
  })
})

describe('updateProduct', () => {
  it('拒绝 safety_info_confirmed 与系统字段', async () => {
    const created = await createProduct(db, { name: 'Edit', category_id: '259497' }, 'dev')
    expect(() =>
      updateProduct(db, created.productId, { safety_info_confirmed: true } as never, 'dev'),
    ).toThrowError(/不可通过商品更新写入/)
  })

  it('改名写字段级 update 日志，price 存分', async () => {
    const created = await createProduct(db, { name: 'Stara nazwa', category_id: '259497' }, 'dev')
    updateProduct(db, created.productId, { name: 'Nowa nazwa', price: 12.34 }, 'dev')
    const product = db.prepare('SELECT price_minor, name FROM products WHERE product_id = ?').get(created.productId) as {
      price_minor: number
      name: string
    }
    expect(product.name).toBe('Nowa nazwa')
    expect(product.price_minor).toBe(1234)
    const log = db
      .prepare("SELECT * FROM change_logs WHERE entity_id = ? AND field = 'name' ORDER BY seq DESC LIMIT 1")
      .get(created.productId) as Record<string, unknown>
    expect(JSON.parse(String(log.old_value))).toBe('Stara nazwa')
    expect(JSON.parse(String(log.new_value))).toBe('Nowa nazwa')
  })
})

describe('code_counters digits 口径', () => {
  const key = { template_id: '', scope: 'global' as const, scope_ref_id: '', prefix: 'T-' }

  it('新建 counter 行按传入 digits 写入', async () => {
    const port = createSygnaturaPort(db)
    const result = await allocateSygnatura(port, { counterKey: key, digits: 8 })
    expect(result.sygnatura).toBe('T-00000001')
    const row = db
      .prepare("SELECT digits FROM code_counters WHERE scope = 'global' AND prefix = 'T-'")
      .get() as { digits: number }
    expect(Number(row.digits)).toBe(8)
  })

  it('已有 counter 行忽略传入 digits，沿用行内值', async () => {
    const port = createSygnaturaPort(db)
    const result = await allocateSygnatura(port, { counterKey: key, digits: 6 })
    expect(result.sygnatura).toBe('T-00000002')
    const row = db
      .prepare("SELECT digits FROM code_counters WHERE scope = 'global' AND prefix = 'T-'")
      .get() as { digits: number }
    expect(Number(row.digits)).toBe(8)
  })
})

describe('软删除与恢复', () => {
  it('删除写 deleted_at 与 delete 日志，恢复写 update 日志', async () => {
    const created = await createProduct(db, { name: 'Do usunięcia', category_id: '259497' }, 'dev')
    softDeleteProduct(db, created.productId, 'dev')

    const deleted = db.prepare('SELECT deleted_at FROM products WHERE product_id = ?').get(created.productId) as {
      deleted_at: string | null
    }
    expect(deleted.deleted_at).not.toBeNull()
    const deleteLog = db
      .prepare("SELECT * FROM change_logs WHERE entity_id = ? AND field = 'deleted_at' ORDER BY seq DESC LIMIT 1")
      .get(created.productId) as Record<string, unknown>
    expect(deleteLog.action).toBe('delete')

    restoreProduct(db, created.productId, 'dev')
    const restored = db.prepare('SELECT deleted_at FROM products WHERE product_id = ?').get(created.productId) as {
      deleted_at: string | null
    }
    expect(restored.deleted_at).toBeNull()
    const restoreLog = db
      .prepare("SELECT * FROM change_logs WHERE entity_id = ? AND field = 'deleted_at' ORDER BY seq DESC LIMIT 1")
      .get(created.productId) as Record<string, unknown>
    expect(restoreLog.action).toBe('update')
  })
})
