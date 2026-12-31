import { describe, expect, it } from 'vitest'

import {
  applyTemplate,
  createTemplate,
  deleteTemplate,
  getTemplate,
  listTemplates,
  matchTemplateProducts,
  previewTemplateApply,
  updateTemplate,
} from '../src/repositories/templates'
import type { TemplateInput } from '../src/repositories/templates'
import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import { createReadyDb } from './helpers/nodeDb'

const NOW = '2026-03-10T08:00:00.000Z'

function baseInput(overrides: Partial<TemplateInput> = {}): TemplateInput {
  return {
    name: '运动装备模板',
    template_type: 'global',
    priority: 0,
    match_rules: {},
    defaults: { brand: 'Merida', stock: 5 },
    category_defaults: {},
    field_policies: { brand: 'default_value', stock: 'default_value' },
    manufacturer_profile_id: null,
    responsible_person_profile_id: null,
    safety_info_template_id: null,
    ...overrides,
  }
}

describe('T241 模板仓储（创建/更新/删除）', () => {
  it('创建成功：版本 1、JSON 列落库、列表解析回对象、实体日志 source=mobile', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const created = await createTemplate(db, baseInput(), identity.device_id, NOW)
      expect(created.version).toBe(1)
      expect(created.template_id.startsWith('tpl_')).toBe(true)

      const raw = await db.query('SELECT * FROM product_templates WHERE template_id = ?', [created.template_id])
      expect(typeof raw[0].defaults).toBe('string')
      expect(JSON.parse(String(raw[0].defaults))).toEqual({ brand: 'Merida', stock: 5 })

      const list = await listTemplates(db)
      expect(list).toHaveLength(1)
      expect(list[0].defaults).toEqual({ brand: 'Merida', stock: 5 })
      expect(list[0].field_policies).toEqual({ brand: 'default_value', stock: 'default_value' })

      const logs = await db.query('SELECT * FROM change_logs WHERE entity_id = ?', [created.template_id])
      expect(logs).toHaveLength(1)
      expect(logs[0].entity_type).toBe('product_template')
      expect(logs[0].field).toBe('__entity__')
      expect(logs[0].action).toBe('create')
      expect(logs[0].source).toBe('mobile')
    } finally {
      close()
    }
  })

  it('非法输入逐个拒绝：空名称 / match_rules 未知键 / defaults 禁区字段 / 策略禁区字段', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)

      await expect(createTemplate(db, baseInput({ name: '  ' }), identity.device_id, NOW)).rejects.toThrow('模板名称不能为空')

      await expect(
        createTemplate(
          db,
          baseInput({ match_rules: { price: ['x'] } as unknown as TemplateInput['match_rules'] }),
          identity.device_id,
          NOW,
        ),
      ).rejects.toThrow('match_rules 出现未知键 price')

      await expect(
        createTemplate(db, baseInput({ defaults: { price: 10 } }), identity.device_id, NOW),
      ).rejects.toThrow('模板校验失败')

      await expect(
        createTemplate(
          db,
          baseInput({ field_policies: { product_status: 'default_value' } as unknown as TemplateInput['field_policies'] }),
          identity.device_id,
          NOW,
        ),
      ).rejects.toThrow('模板校验失败')
    } finally {
      close()
    }
  })

  it('更新：版本 +1、仅变更字段记 update 日志；不存在的模板报 ENTITY_NOT_FOUND', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const created = await createTemplate(db, baseInput(), identity.device_id, NOW)

      const updated = await updateTemplate(db, created.template_id, { priority: 7 }, identity.device_id, NOW)
      expect(updated.version).toBe(2)
      expect(updated.priority).toBe(7)

      const logs = await db.query(
        "SELECT * FROM change_logs WHERE entity_id = ? AND action = 'update' ORDER BY seq",
        [created.template_id],
      )
      expect(logs).toHaveLength(1)
      expect(logs[0].field).toBe('priority')
      expect(JSON.parse(String(logs[0].old_value))).toBe(0)
      expect(JSON.parse(String(logs[0].new_value))).toBe(7)

      await expect(
        updateTemplate(db, 'tpl_missing', { priority: 1 }, identity.device_id, NOW),
      ).rejects.toThrow('模板不存在：tpl_missing')
    } finally {
      close()
    }
  })

  it('删除：被 export_jobs 引用时拒绝；无引用时删除并记实体日志', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const created = await createTemplate(db, baseInput(), identity.device_id, NOW)

      await db.run(
        'INSERT INTO export_jobs (job_id, file_name, template_id, created_at) VALUES (?, ?, ?, ?)',
        ['job_t241', 'export.csv', created.template_id, NOW],
      )
      await expect(deleteTemplate(db, created.template_id, identity.device_id, NOW)).rejects.toThrow(
        '模板已被导出任务引用，无法删除',
      )

      await db.run('DELETE FROM export_jobs WHERE job_id = ?', ['job_t241'])
      await deleteTemplate(db, created.template_id, identity.device_id, NOW)
      expect(await getTemplate(db, created.template_id)).toBeNull()

      const logs = await db.query(
        "SELECT * FROM change_logs WHERE entity_id = ? AND action = 'delete'",
        [created.template_id],
      )
      expect(logs).toHaveLength(1)
      expect(JSON.parse(String(logs[0].old_value))).toEqual({ name: '运动装备模板', version: 1 })
    } finally {
      close()
    }
  })
})

describe('T242 模板匹配 / 预览 / 应用', () => {
  it('matchTemplateProducts 按品牌规则过滤未删除商品', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const template = await createTemplate(
        db,
        baseInput({ match_rules: { brand: ['Merida'] } }),
        identity.device_id,
        NOW,
      )
      const hit = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower A', brand: 'Merida' } })
      await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower B', brand: 'Kross' } })
      const removed = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower C', brand: 'Merida' } })
      await db.run('UPDATE products SET deleted_at = ? WHERE product_id = ?', [NOW, removed.productId])

      const matched = await matchTemplateProducts(db, template.template_id)
      expect(matched.map((item) => item.product_id)).toEqual([hit.productId])
    } finally {
      close()
    }
  })

  it('预览：非空值默认保留（keep），覆盖开关下写入（apply），未设值字段跳过（skip）', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const template = await createTemplate(db, baseInput(), identity.device_id, NOW)
      const product = await createProduct(db, {
        deviceId: identity.device_id,
        input: { name: 'Rower', brand: 'Kross' },
      })

      const keep = await previewTemplateApply(db, {
        templateId: template.template_id,
        productIds: [product.productId],
        overwriteExisting: false,
      })
      const brandKeep = keep[0].changes.find((change) => change.field === 'brand')
      expect(brandKeep?.action).toBe('keep')
      expect(brandKeep?.reason).toBe('保留（非空）')

      const overwrite = await previewTemplateApply(db, {
        templateId: template.template_id,
        productIds: [product.productId],
        overwriteExisting: true,
      })
      const brandApply = overwrite[0].changes.find((change) => change.field === 'brand')
      expect(brandApply?.action).toBe('apply')
      expect(brandApply?.templateValue).toBe('Merida')
      expect(overwrite[0].applyCount).toBe(2)
    } finally {
      close()
    }
  })

  it('应用：单事务写库并逐字段记 mobile 日志，汇总计数正确', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const template = await createTemplate(db, baseInput(), identity.device_id, NOW)
      const a = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower A', brand: 'Kross' } })
      const b = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower B', brand: 'Trek' } })

      const summary = await applyTemplate(
        db,
        { templateId: template.template_id, productIds: [a.productId, b.productId], overwriteExisting: true },
        identity.device_id,
        NOW,
      )
      expect(summary).toEqual({ appliedProducts: 2, appliedFields: 4, skippedProducts: 0 })

      const rows = await db.query('SELECT brand, stock FROM products ORDER BY sygnatura')
      expect(rows.map((row) => ({ brand: row.brand, stock: Number(row.stock) }))).toEqual([
        { brand: 'Merida', stock: 5 },
        { brand: 'Merida', stock: 5 },
      ])

      const logs = await db.query(
        "SELECT * FROM change_logs WHERE entity_type = 'product' AND action = 'update' AND source = 'mobile'",
      )
      expect(logs).toHaveLength(4)
      expect(new Set(logs.map((log) => String(log.field)))).toEqual(new Set(['brand', 'stock']))
    } finally {
      close()
    }
  })

  it('重复应用（不覆盖）全部跳过；对已删除商品报错', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const template = await createTemplate(db, baseInput(), identity.device_id, NOW)
      const product = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower' } })
      await applyTemplate(
        db,
        { templateId: template.template_id, productIds: [product.productId], overwriteExisting: true },
        identity.device_id,
        NOW,
      )

      const second = await applyTemplate(
        db,
        { templateId: template.template_id, productIds: [product.productId], overwriteExisting: false },
        identity.device_id,
        NOW,
      )
      expect(second).toEqual({ appliedProducts: 0, appliedFields: 0, skippedProducts: 1 })

      await db.run('UPDATE products SET deleted_at = ? WHERE product_id = ?', [NOW, product.productId])
      await expect(
        applyTemplate(
          db,
          { templateId: template.template_id, productIds: [product.productId], overwriteExisting: true },
          identity.device_id,
          NOW,
        ),
      ).rejects.toThrow('商品已删除，不能套用模板')
    } finally {
      close()
    }
  })
})
