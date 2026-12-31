import { createReadyDb } from './helpers/nodeDb'
import {
  confirmSafetyInfo,
  createProduct,
  listProducts,
  restoreProduct,
  setStatus,
  softDeleteProduct,
  updateProductFields,
} from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'

import { describe, expect, it } from 'vitest'

async function seedProfile(db: Awaited<ReturnType<typeof createReadyDb>>['db'], table: string, id: string, name: string) {
  await db.run(
    `INSERT INTO ${table} (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`,
    [id, name, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z'],
  )
}

describe('T239 状态迁移 / 删除恢复 / 安全确认', () => {
  it('未确认安全信息不得进 ready；补齐全部硬门后 draft→ready→exported→archived', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, '2026-01-01T00:00:00.000Z')
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower' } })

      await expect(
        setStatus(db, { productId: created.productId, deviceId: identity.device_id, to: 'ready' }),
      ).rejects.toThrow('安全信息')

      await updateProductFields(db, {
        productId: created.productId,
        deviceId: identity.device_id,
        patch: { gtin: '12345678', price: 199.99, safety_info: 'Ostrzeżenie: ryzyko upadku' },
      })
      await expect(
        setStatus(db, { productId: created.productId, deviceId: identity.device_id, to: 'ready' }),
      ).rejects.toThrow('人工确认')

      await confirmSafetyInfo(db, { productId: created.productId, deviceId: identity.device_id })
      await expect(
        setStatus(db, { productId: created.productId, deviceId: identity.device_id, to: 'ready' }),
      ).rejects.toThrow('必填')

      await seedProfile(db, 'manufacturer_profiles', 'mp_t239', 'Fabryka')
      await seedProfile(db, 'responsible_person_profiles', 'rp_t239', 'Osoba')
      await db.run('UPDATE products SET manufacturer_profile_id = ?, responsible_person_profile_id = ? WHERE product_id = ?', [
        'mp_t239',
        'rp_t239',
        created.productId,
      ])

      const ready = await setStatus(db, {
        productId: created.productId,
        deviceId: identity.device_id,
        to: 'ready',
        now: '2026-03-05T10:00:00.000Z',
      })
      expect(ready.product_status).toBe('ready')
      // ready 阶段类目路径缺失只是警告，不阻断。
      expect(ready.category_path).toBeNull()

      const statusLogs = await db.query("SELECT * FROM change_logs WHERE field = 'product_status' ORDER BY seq")
      expect(statusLogs).toHaveLength(1)
      expect(statusLogs[0]).toMatchObject({ source: 'mobile', device_id: identity.device_id, changed_at: '2026-03-05T10:00:00.000Z' })
      expect(JSON.parse(String(statusLogs[0].old_value))).toBe('draft')
      expect(JSON.parse(String(statusLogs[0].new_value))).toBe('ready')

      await setStatus(db, { productId: created.productId, deviceId: identity.device_id, to: 'exported' })
      const archived = await setStatus(db, { productId: created.productId, deviceId: identity.device_id, to: 'archived' })
      expect(archived.product_status).toBe('archived')

      await expect(
        setStatus(db, { productId: created.productId, deviceId: identity.device_id, to: 'ready' }),
      ).rejects.toThrow('不允许的状态迁移')

      // 确认安全信息幂等：不再写第二条日志。
      const before = (await db.query("SELECT COUNT(*) AS c FROM change_logs WHERE field = 'safety_info_confirmed'"))[0].c
      await confirmSafetyInfo(db, { productId: created.productId, deviceId: identity.device_id })
      expect((await db.query("SELECT COUNT(*) AS c FROM change_logs WHERE field = 'safety_info_confirmed'"))[0].c).toBe(before)
    } finally {
      close()
    }
  })

  it('软删除后列表不可见且禁止编辑；恢复后重新可见', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Krzesło' } })

      await softDeleteProduct(db, { productId: created.productId, deviceId: identity.device_id, now: '2026-03-06T12:00:00.000Z' })
      expect(await listProducts(db)).toHaveLength(0)
      await expect(
        updateProductFields(db, { productId: created.productId, deviceId: identity.device_id, patch: { name: 'x' } }),
      ).rejects.toThrow('商品已删除')
      await expect(
        softDeleteProduct(db, { productId: created.productId, deviceId: identity.device_id }),
      ).rejects.toThrow('商品已删除')

      const tombstone = await db.query('SELECT deleted_at FROM products WHERE product_id = ?', [created.productId])
      expect(tombstone[0].deleted_at).toBe('2026-03-06T12:00:00.000Z')

      // 恢复幂等：重复恢复不再写第二条 delete_at 日志。
      await restoreProduct(db, { productId: created.productId, deviceId: identity.device_id })
      expect(await listProducts(db)).toHaveLength(1)
      await restoreProduct(db, { productId: created.productId, deviceId: identity.device_id })
      const deleteLogs = await db.query("SELECT * FROM change_logs WHERE field = 'deleted_at'")
      expect(deleteLogs).toHaveLength(2) // delete + update(restore)
    } finally {
      close()
    }
  })
})
