import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  applyTemplate,
  createTemplate,
  deleteTemplate,
  previewTemplateApply,
  updateTemplate,
} from '../electron/services/templateWriteService'
import type { TemplateInput } from '../electron/services/templateWriteService'
import { createProduct } from '../electron/services/productWriteService'
import { getTemplate } from '../electron/services/templateService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
let dir = ''
let db: DatabaseSync
const NOW = '2026-01-01T00:00:00.000Z'

function baseInput(overrides: Partial<TemplateInput> = {}): TemplateInput {
  return {
    name: 'Zabawki globalny',
    template_type: 'global',
    priority: 10,
    match_rules: {},
    defaults: { brand: 'bez marki', stock: 5 },
    category_defaults: {},
    field_policies: { brand: 'default_value', stock: 'default_value' },
    manufacturer_profile_id: null,
    responsible_person_profile_id: null,
    safety_info_template_id: null,
    ...overrides,
  }
}

function insertProduct(id: string, overrides: { brand?: string; name?: string; price?: number | null } = {}): void {
  db.prepare(
    `INSERT INTO products (product_id, sygnatura, sygnatura_manual_override, name, category_id, brand, price_minor,
       stock, category_params, product_status, created_at, updated_at)
     VALUES (?, ?, 0, ?, '259497', ?, ?, 0, '{}', 'draft', ?, ?)`,
  ).run(
    id,
    `S-${id}`,
    overrides.name ?? `Produkt ${id}`,
    overrides.brand ?? '',
    overrides.price === undefined ? 1999 : overrides.price === null ? null : Math.round(overrides.price * 100),
    NOW,
    NOW,
  )
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-template-'))
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 1')
  db.exec('COMMIT')
  db.prepare('INSERT INTO manufacturer_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
    'm1',
    'Producent',
    NOW,
    NOW,
  )
  db.prepare('INSERT INTO responsible_person_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(
    'r1',
    'Osoba',
    NOW,
    NOW,
  )
  db.prepare(
    `INSERT INTO safety_info_templates (template_id, name, content_pl, requires_manual_confirm, created_at, updated_at)
     VALUES ('s1', 'BHP', 'Treść BHP', 1, ?, ?)`,
  ).run(NOW, NOW)
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  db.exec('DELETE FROM export_jobs')
  db.exec('DELETE FROM product_templates')
  db.exec('DELETE FROM products')
  db.exec('DELETE FROM change_logs')
  db.exec("DELETE FROM code_counters WHERE scope = 'template'")
})

describe('模板 CRUD 与版本', () => {
  it('创建模板：version=1，并写实体级 create 日志', () => {
    const created = createTemplate(db, baseInput(), 'dev')
    expect(created.version).toBe(1)
    expect(getTemplate(db, created.template_id)?.name).toBe('Zabawki globalny')

    const log = db
      .prepare("SELECT * FROM change_logs WHERE entity_type = 'product_template' AND entity_id = ?")
      .get(created.template_id) as Record<string, unknown>
    expect(log.action).toBe('create')
    expect(log.field).toBe('__entity__')
  })

  it('保存模板时版本 +1，并记录字段日志', () => {
    const created = createTemplate(db, baseInput(), 'dev')
    const updated = updateTemplate(db, created.template_id, { priority: 20, defaults: { brand: 'Nowa marka' } }, 'dev')
    expect(updated.version).toBe(2)

    const logs = db
      .prepare("SELECT field FROM change_logs WHERE entity_type = 'product_template' AND entity_id = ? AND action = 'update'")
      .all(created.template_id) as Array<{ field: string }>
    expect(logs.map((row) => row.field).sort()).toEqual(['defaults', 'priority'])
  })

  it('默认值含 price / field_policies.price=default_value 被拒', () => {
    expect(() => createTemplate(db, baseInput({ defaults: { price: 10 } }), 'dev')).toThrowError(/模板校验失败/)
    try {
      createTemplate(db, baseInput({ defaults: { price: 10 } }), 'dev')
    } catch (error) {
      const issues = (error as { issues: Array<{ code: string }> }).issues
      expect(issues.map((issue) => issue.code)).toContain('TEMPLATE_FORBIDDEN_DEFAULT')
    }

    try {
      createTemplate(
        db,
        baseInput({ defaults: {}, field_policies: { price: 'default_value' } }),
        'dev',
      )
      throw new Error('should fail')
    } catch (error) {
      const issues = (error as { issues: Array<{ code: string }> }).issues
      expect(issues.map((issue) => issue.code)).toContain('TEMPLATE_POLICY_NOT_ALLOWED')
    }
  })

  it('删除模板写 delete 日志；被导出任务引用时拒绝', () => {
    const created = createTemplate(db, baseInput(), 'dev')
    deleteTemplate(db, created.template_id, 'dev')
    expect(getTemplate(db, created.template_id)).toBeNull()

    const second = createTemplate(db, baseInput({ name: 'Drugi' }), 'dev')
    db.prepare(
      `INSERT INTO export_jobs (job_id, file_name, template_id, status, created_at)
       VALUES ('j1', 'x.csv', ?, 'queued', ?)`,
    ).run(second.template_id, NOW)
    expect(() => deleteTemplate(db, second.template_id, 'dev')).toThrowError(/无法删除/)
  })
})

describe('预览与批量应用', () => {
  it('默认只填空字段：非空字段标记保留（非空），price/gtin 永不套用', () => {
    insertProduct('p1', { brand: 'Istniejąca', price: 19.99 })
    const template = createTemplate(db, baseInput(), 'dev')

    const [preview] = previewTemplateApply(db, {
      templateId: template.template_id,
      productIds: ['p1'],
      overwriteExisting: false,
    })
    const byField = new Map(preview.changes.map((change) => [change.field, change]))
    expect(byField.get('brand')?.action).toBe('keep')
    expect(byField.get('brand')?.reason).toBe('保留（非空）')
    // core 语义：`0` 不算空值，因此 stock=0 也被视为已有值
    expect(byField.get('stock')?.action).toBe('keep')
    expect(preview.changes.some((change) => change.field === 'price' && change.action === 'apply')).toBe(false)
    expect(preview.changes.some((change) => change.field === 'gtin' && change.action === 'apply')).toBe(false)

    const overwritten = previewTemplateApply(db, {
      templateId: template.template_id,
      productIds: ['p1'],
      overwriteExisting: true,
    })[0]
    expect(overwritten.changes.find((change) => change.field === 'brand')?.action).toBe('apply')
    expect(overwritten.changes.find((change) => change.field === 'stock')?.action).toBe('apply')
  })

  it('应用模板写字段日志且不递增模板版本', () => {
    insertProduct('p1')
    const template = createTemplate(db, baseInput(), 'dev')

    const summary = applyTemplate(
      db,
      { templateId: template.template_id, productIds: ['p1'], overwriteExisting: true },
      'dev',
    )
    expect(summary.appliedProducts).toBe(1)
    expect(summary.appliedFields).toBe(2)

    const row = db.prepare('SELECT brand, stock FROM products WHERE product_id = ?').get('p1') as {
      brand: string
      stock: number
    }
    expect(row.brand).toBe('bez marki')
    expect(Number(row.stock)).toBe(5)
    expect(getTemplate(db, template.template_id)?.version).toBe(1)

    const logs = db
      .prepare("SELECT field FROM change_logs WHERE entity_id = 'p1' AND action = 'update'")
      .all() as Array<{ field: string }>
    expect(logs.map((log) => log.field).sort()).toEqual(['brand', 'stock'])
  })

  it('field_policies=must_fill 的字段不被填充（price/gtin 保持原值）', () => {
    insertProduct('p1', { price: null })
    const template = createTemplate(
      db,
      baseInput({
        defaults: { brand: 'bez marki' },
        field_policies: { brand: 'default_value', price: 'must_fill', gtin: 'must_fill' },
      }),
      'dev',
    )
    applyTemplate(db, { templateId: template.template_id, productIds: ['p1'], overwriteExisting: true }, 'dev')
    const row = db.prepare('SELECT price_minor, gtin FROM products WHERE product_id = ?').get('p1') as {
      price_minor: number | null
      gtin: string | null
    }
    expect(row.price_minor).toBeNull()
    expect(row.gtin).toBeNull()
  })

  it('无可用 patch 的商品计入 skippedProducts', () => {
    insertProduct('p1')
    const template = createTemplate(db, baseInput(), 'dev')
    const summary = applyTemplate(
      db,
      { templateId: template.template_id, productIds: ['p1'], overwriteExisting: false },
      'dev',
    )
    const again = applyTemplate(
      db,
      { templateId: template.template_id, productIds: ['p1'], overwriteExisting: false },
      'dev',
    )
    expect(summary.appliedProducts).toBe(1)
    expect(again.appliedProducts).toBe(0)
    expect(again.skippedProducts).toBe(1)
  })
})

describe('模板计数器', () => {
  it('创建商品带 templateId 时使用模板前缀与位数', async () => {
    const template = createTemplate(
      db,
      baseInput({
        defaults: { sygnatura_prefix: 'ZB-', sygnatura_digits: 4 },
        field_policies: { sygnatura: 'prefix_auto' },
      }),
      'dev',
    )
    const created = await createProduct(db, { name: 'Zabawka', category_id: '259497' }, 'dev', {
      templateId: template.template_id,
    })
    expect(created.sygnatura).toBe('ZB-0001')

    const counter = db
      .prepare("SELECT * FROM code_counters WHERE scope = 'template' AND template_id = ?")
      .get(template.template_id) as Record<string, unknown>
    expect(Number(counter.current_seq)).toBe(1)
    expect(Number(counter.digits)).toBe(4)
  })
})
