import { describe, expect, it } from 'vitest'

import {
  createProfile,
  createSafetyTemplate,
  deleteProfile,
  deleteSafetyTemplate,
  getProfile,
  listProfiles,
  listSafetyTemplatesFull,
  updateProfile,
  updateSafetyTemplate,
} from '../src/repositories/profiles'
import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import { createReadyDb } from './helpers/nodeDb'

const NOW = '2026-03-10T08:00:00.000Z'

describe('T244 档案仓储（创建/更新/删除 + 安全模板）', () => {
  it('创建档案：名称 trim、国家回落 PL、ID 前缀正确、实体日志 source=mobile', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const mp = await createProfile(
        db,
        'manufacturer',
        { name: '  Fabryka Rowerów  ', address_line: 'Ul. Kolarska 1', postal_city: '30-001 Kraków', country: '  ', email: '', phone: '' },
        identity.device_id,
        NOW,
      )
      expect(mp.profile_id.startsWith('mp_')).toBe(true)
      expect(mp.name).toBe('Fabryka Rowerów')
      expect(mp.country).toBe('PL')

      const rp = await createProfile(
        db,
        'responsible',
        { name: 'Jan Kowalski', address_line: '', postal_city: '', country: 'DE', email: 'jan@example.com', phone: '+49' },
        identity.device_id,
        NOW,
      )
      expect(rp.profile_id.startsWith('rp_')).toBe(true)

      const mfrs = await listProfiles(db, 'manufacturer')
      expect(mfrs).toHaveLength(1)
      expect(mfrs[0].name).toBe('Fabryka Rowerów')

      const logs = await db.query('SELECT * FROM change_logs WHERE entity_id = ?', [mp.profile_id])
      expect(logs).toHaveLength(1)
      expect(logs[0].entity_type).toBe('manufacturer_profile')
      expect(logs[0].field).toBe('__entity__')
      expect(logs[0].action).toBe('create')
      expect(logs[0].source).toBe('mobile')
    } finally {
      close()
    }
  })

  it('非法输入与不存在实体逐个拒绝（档案 + 安全模板必填校验）', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)

      await expect(
        createProfile(db, 'manufacturer', { name: '   ', address_line: '', postal_city: '', country: '', email: '', phone: '' }, identity.device_id, NOW),
      ).rejects.toThrow('档案名称不能为空')

      await expect(updateProfile(db, 'manufacturer', 'mp_missing', { name: 'X' }, identity.device_id, NOW)).rejects.toThrow('档案不存在')
      await expect(deleteProfile(db, 'manufacturer', 'mp_missing', identity.device_id, NOW)).rejects.toThrow('档案不存在')

      await expect(
        createSafetyTemplate(db, { name: '', category_scope: null, content_pl: 'X', requires_manual_confirm: true }, identity.device_id, NOW),
      ).rejects.toThrow('安全信息模板名称不能为空')
      await expect(
        createSafetyTemplate(db, { name: 'OK', category_scope: null, content_pl: '  ', requires_manual_confirm: true }, identity.device_id, NOW),
      ).rejects.toThrow('安全信息内容不能为空')
      await expect(updateSafetyTemplate(db, 'sit_missing', { name: 'X' }, identity.device_id, NOW)).rejects.toThrow('安全信息模板不存在')
      await expect(deleteSafetyTemplate(db, 'sit_missing', identity.device_id, NOW)).rejects.toThrow('安全信息模板不存在')
    } finally {
      close()
    }
  })

  it('更新档案：仅变更字段写 update 日志，库内值同步', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const mp = await createProfile(
        db,
        'manufacturer',
        { name: 'Fabryka', address_line: 'A1', postal_city: '30-001', country: 'PL', email: 'old@x.pl', phone: '' },
        identity.device_id,
        NOW,
      )
      await updateProfile(db, 'manufacturer', mp.profile_id, { country: 'DE', email: 'new@x.pl' }, identity.device_id, NOW)

      const row = await getProfile(db, 'manufacturer', mp.profile_id)
      expect(row?.country).toBe('DE')
      expect(row?.email).toBe('new@x.pl')
      expect(row?.name).toBe('Fabryka')

      const updates = await db.query(
        "SELECT * FROM change_logs WHERE entity_id = ? AND action = 'update' ORDER BY seq",
        [mp.profile_id],
      )
      expect(updates.map((log) => log.field)).toEqual(['country', 'email'])
      expect(JSON.parse(String(updates[0].old_value))).toBe('PL')
      expect(JSON.parse(String(updates[0].new_value))).toBe('DE')
    } finally {
      close()
    }
  })

  it('删除档案：被商品或模板引用时阻断，解除引用后可删并写 delete 日志', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const mp = await createProfile(
        db,
        'manufacturer',
        { name: 'Fabryka', address_line: '', postal_city: '', country: 'PL', email: '', phone: '' },
        identity.device_id,
        NOW,
      )
      const rp = await createProfile(
        db,
        'responsible',
        { name: 'Osoba', address_line: '', postal_city: '', country: 'PL', email: '', phone: '' },
        identity.device_id,
        NOW,
      )
      const product = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower A', brand: 'Merida' } })
      await db.run('UPDATE products SET manufacturer_profile_id = ? WHERE product_id = ?', [mp.profile_id, product.productId])
      await db.run(
        `INSERT INTO product_templates (template_id, name, template_type, priority, match_rules, defaults, category_defaults, field_policies, responsible_person_profile_id, version, created_at, updated_at)
         VALUES ('tpl_ref', '引用档案', 'global', 0, '{}', '{}', '{}', '{}', ?, 1, ?, ?)`,
        [rp.profile_id, NOW, NOW],
      )

      await expect(deleteProfile(db, 'manufacturer', mp.profile_id, identity.device_id, NOW)).rejects.toThrow('档案仍被商品或模板引用，无法删除')
      await expect(deleteProfile(db, 'responsible', rp.profile_id, identity.device_id, NOW)).rejects.toThrow('档案仍被商品或模板引用，无法删除')

      await db.run('UPDATE products SET manufacturer_profile_id = NULL WHERE product_id = ?', [product.productId])
      await db.run("DELETE FROM product_templates WHERE template_id = 'tpl_ref'")
      await deleteProfile(db, 'manufacturer', mp.profile_id, identity.device_id, NOW)
      expect(await getProfile(db, 'manufacturer', mp.profile_id)).toBeNull()

      const logs = await db.query(
        "SELECT * FROM change_logs WHERE entity_id = ? AND action = 'delete'",
        [mp.profile_id],
      )
      expect(logs).toHaveLength(1)
      expect(JSON.parse(String(logs[0].old_value))).toEqual({ name: 'Fabryka' })
      expect(logs[0].source).toBe('mobile')
    } finally {
      close()
    }
  })

  it('安全模板：创建布尔往返、更新 diff 日志、被模板引用删除阻断、解除后可删', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, NOW)
      const sit = await createSafetyTemplate(
        db,
        { name: '警示模板', category_scope: ' row ', content_pl: 'Ostrzeżenie: ostre krawedzie', requires_manual_confirm: false },
        identity.device_id,
        NOW,
      )
      expect(sit.template_id.startsWith('sit_')).toBe(true)

      const list = await listSafetyTemplatesFull(db)
      expect(list).toHaveLength(1)
      expect(list[0].requires_manual_confirm).toBe(false)
      expect(list[0].category_scope).toBe('row')

      await updateSafetyTemplate(
        db,
        sit.template_id,
        { content_pl: 'Ostrzezenie: male czesci', requires_manual_confirm: true },
        identity.device_id,
        NOW,
      )
      const updates = await db.query(
        "SELECT * FROM change_logs WHERE entity_id = ? AND action = 'update' ORDER BY seq",
        [sit.template_id],
      )
      expect(updates.map((log) => log.field)).toEqual(['content_pl', 'requires_manual_confirm'])

      await db.run(
        `INSERT INTO product_templates (template_id, name, template_type, priority, match_rules, defaults, category_defaults, field_policies, safety_info_template_id, version, created_at, updated_at)
         VALUES ('tpl_sit', '引用安全模板', 'global', 0, '{}', '{}', '{}', '{}', ?, 1, ?, ?)`,
        [sit.template_id, NOW, NOW],
      )
      await expect(deleteSafetyTemplate(db, sit.template_id, identity.device_id, NOW)).rejects.toThrow('安全信息模板仍被商品模板引用，无法删除')

      await db.run("DELETE FROM product_templates WHERE template_id = 'tpl_sit'")
      await deleteSafetyTemplate(db, sit.template_id, identity.device_id, NOW)
      expect(await listSafetyTemplatesFull(db)).toHaveLength(0)
    } finally {
      close()
    }
  })
})
