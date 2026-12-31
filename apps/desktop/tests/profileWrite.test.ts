import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  createProfile,
  deleteProfile,
  updateProfile,
} from '../electron/services/profileWriteService'
import type { ProfileInput } from '../electron/services/profileWriteService'
import { createSafetyInfoTemplate, deleteSafetyInfoTemplate, updateSafetyInfoTemplate } from '../electron/services/safetyInfoService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
let dir = ''
let db: DatabaseSync
const NOW = '2026-01-01T00:00:00.000Z'

const input: ProfileInput = {
  name: 'Producent',
  address_line: 'ul. Testowa 1',
  postal_city: '00-001 Warszawa',
  country: 'PL',
  email: 'a@b.pl',
  phone: '123',
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-profile-'))
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 1')
  db.exec('COMMIT')
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  db.exec('DELETE FROM products')
  db.exec('DELETE FROM product_templates')
  db.exec('DELETE FROM safety_info_templates')
  db.exec('DELETE FROM manufacturer_profiles')
  db.exec('DELETE FROM responsible_person_profiles')
  db.exec('DELETE FROM change_logs')
})

describe('档案 CRUD', () => {
  it('创建制造商档案并写实体级日志', () => {
    const created = createProfile(db, 'manufacturer', input, 'dev')
    expect(created.name).toBe('Producent')
    const log = db
      .prepare("SELECT * FROM change_logs WHERE entity_type = 'manufacturer_profile' AND entity_id = ?")
      .get(created.profile_id) as Record<string, unknown>
    expect(log.action).toBe('create')
  })

  it('更新档案写字段日志', () => {
    const created = createProfile(db, 'responsible', input, 'dev')
    const updated = updateProfile(db, 'responsible', created.profile_id, { name: 'Nowa osoba', phone: '999' }, 'dev')
    expect(updated.name).toBe('Nowa osoba')

    const fields = db
      .prepare("SELECT field FROM change_logs WHERE entity_id = ? AND action = 'update'")
      .all(created.profile_id) as Array<{ field: string }>
    expect(fields.map((row) => row.field).sort()).toEqual(['name', 'phone'])
  })

  it('未被引用时可删除，并写 delete 日志', () => {
    const created = createProfile(db, 'manufacturer', input, 'dev')
    deleteProfile(db, 'manufacturer', created.profile_id, 'dev')
    expect(db.prepare('SELECT 1 FROM manufacturer_profiles WHERE profile_id = ?').get(created.profile_id)).toBeUndefined()
    const log = db
      .prepare("SELECT action FROM change_logs WHERE entity_id = ? ORDER BY seq DESC LIMIT 1")
      .get(created.profile_id) as { action: string }
    expect(log.action).toBe('delete')
  })

  it('被商品引用时报 PROFILE_IN_USE', () => {
    const created = createProfile(db, 'manufacturer', input, 'dev')
    db.prepare(
      `INSERT INTO products (product_id, sygnatura, name, category_id, manufacturer_profile_id, created_at, updated_at)
       VALUES ('p1', 'S-1', 'Produkt', '259497', ?, ?, ?)`,
    ).run(created.profile_id, NOW, NOW)
    expect(() => deleteProfile(db, 'manufacturer', created.profile_id, 'dev')).toThrowError(/无法删除/)
    try {
      deleteProfile(db, 'manufacturer', created.profile_id, 'dev')
    } catch (error) {
      expect((error as { code: string }).code).toBe('PROFILE_IN_USE')
    }
  })

  it('被商品模板引用时报 PROFILE_IN_USE', () => {
    const created = createProfile(db, 'responsible', input, 'dev')
    db.prepare(
      `INSERT INTO product_templates (template_id, name, template_type, responsible_person_profile_id, created_at, updated_at)
       VALUES ('t1', 'T', 'global', ?, ?, ?)`,
    ).run(created.profile_id, NOW, NOW)
    expect(() => deleteProfile(db, 'responsible', created.profile_id, 'dev')).toThrowError(/无法删除/)
  })
})

describe('安全信息模板', () => {
  it('requires_manual_confirm 仅存储标记，不影响商品确认状态', () => {
    db.prepare(
      `INSERT INTO products (product_id, sygnatura, name, category_id, created_at, updated_at)
       VALUES ('p1', 'S-1', 'Produkt', '259497', ?, ?)`,
    ).run(NOW, NOW)

    const created = createSafetyInfoTemplate(
      db,
      { name: 'BHP', category_scope: '259497', content_pl: 'Treść', requires_manual_confirm: false },
      'dev',
    )
    expect(created.requires_manual_confirm).toBe(false)
    const row = db
      .prepare('SELECT requires_manual_confirm FROM safety_info_templates WHERE template_id = ?')
      .get(created.template_id) as { requires_manual_confirm: number }
    expect(Number(row.requires_manual_confirm)).toBe(0)
    const product = db.prepare('SELECT safety_info_confirmed FROM products WHERE product_id = ?').get('p1') as {
      safety_info_confirmed: number
    }
    expect(Number(product.safety_info_confirmed)).toBe(0)
  })

  it('更新与删除：被商品模板引用时删除被拒', () => {
    const created = createSafetyInfoTemplate(
      db,
      { name: 'BHP', category_scope: null, content_pl: 'Treść', requires_manual_confirm: true },
      'dev',
    )
    const updated = updateSafetyInfoTemplate(db, created.template_id, { content_pl: 'Nowa treść' }, 'dev')
    expect(updated.content_pl).toBe('Nowa treść')

    db.prepare(
      `INSERT INTO product_templates (template_id, name, template_type, safety_info_template_id, created_at, updated_at)
       VALUES ('t1', 'T', 'global', ?, ?, ?)`,
    ).run(created.template_id, NOW, NOW)
    expect(() => deleteSafetyInfoTemplate(db, created.template_id, 'dev')).toThrowError(/无法删除/)
  })
})
