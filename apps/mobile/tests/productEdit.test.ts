import { createReadyDb } from './helpers/nodeDb'
import { createProduct, getProductDetail, updateProductFields } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'

import { describe, expect, it } from 'vitest'

describe('T172 简化新建', () => {
  it('只给标题即可入库：分配 MB 前缀 sygnatura 并写实体级 create 日志', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, '2026-01-01T00:00:00.000Z')
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Rower miejski' } })

      expect(created.sygnatura).toBe('MB000001')
      const detail = await getProductDetail(db, created.productId)
      expect(detail?.product.name).toBe('Rower miejski')
      expect(detail?.product.product_status).toBe('draft')

      const logs = await db.query('SELECT * FROM change_logs ORDER BY seq')
      expect(logs).toHaveLength(1)
      expect(logs[0]).toMatchObject({
        entity_type: 'product',
        entity_id: created.productId,
        field: '__entity__',
        action: 'create',
        source: 'mobile',
        device_id: identity.device_id,
      })
      expect(JSON.parse(String(logs[0].new_value))).toEqual({ sygnatura: 'MB000001' })

      const second = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Kask' } })
      expect(second.sygnatura).toBe('MB000002')
    } finally {
      close()
    }
  })

  it('空标题被拒绝，不落库', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      await expect(createProduct(db, { deviceId: identity.device_id, input: { name: '   ' } })).rejects.toThrow()
      expect(await db.query('SELECT product_id FROM products')).toHaveLength(0)
    } finally {
      close()
    }
  })
})

describe('T173 快速编辑写 change_logs', () => {
  it('逐字段写日志，device_id 为本机移动身份、source=mobile，价格按 price_minor 整数', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, '2026-01-01T00:00:00.000Z')
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Lampa' } })

      const result = await updateProductFields(db, {
        productId: created.productId,
        deviceId: identity.device_id,
        patch: { name: 'Lampa biurkowa', price: 199.99, stock: 7 },
        now: '2026-02-02T10:00:00.000Z',
      })

      expect(result.updatedFields.sort()).toEqual(['name', 'price', 'stock'])
      expect(result.product.price).toBe(199.99)
      expect(result.product.stock).toBe(7)

      const logs = (
        await db.query("SELECT * FROM change_logs WHERE field IN ('name','price','stock') ORDER BY seq")
      ) as Array<Record<string, unknown>>
      expect(logs).toHaveLength(3)
      for (const log of logs) {
        expect(log.device_id).toBe(identity.device_id)
        expect(log.source).toBe('mobile')
        expect(log.action).toBe('update')
        expect(log.changed_at).toBe('2026-02-02T10:00:00.000Z')
      }
      const priceLog = logs.find((log) => log.field === 'price')
      expect(JSON.parse(String(priceLog?.new_value))).toBe(19999)
      expect(priceLog?.old_value).toBeNull()
      const nameLog = logs.find((log) => log.field === 'name')
      expect(JSON.parse(String(nameLog?.new_value))).toBe('Lampa biurkowa')
    } finally {
      close()
    }
  })

  it('无变化不写日志，非法值抛校验错误', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Krzesło' } })
      const before = (await db.query('SELECT COUNT(*) AS total FROM change_logs'))[0].total

      const noop = await updateProductFields(db, {
        productId: created.productId,
        deviceId: identity.device_id,
        patch: { name: 'Krzesło' },
      })
      expect(noop.updatedFields).toEqual([])
      expect((await db.query('SELECT COUNT(*) AS total FROM change_logs'))[0].total).toBe(before)

      await expect(
        updateProductFields(db, {
          productId: created.productId,
          deviceId: identity.device_id,
          patch: { gtin: '123' },
        }),
      ).rejects.toThrow()
      await expect(
        updateProductFields(db, {
          productId: created.productId,
          deviceId: identity.device_id,
          patch: { name: 'x'.repeat(76) },
        }),
      ).rejects.toThrow()
    } finally {
      close()
    }
  })
})
