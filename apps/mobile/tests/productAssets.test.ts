import { createReadyDb } from './helpers/nodeDb'
import { addAsset, assetRelPath, extensionOf, removeAsset } from '../src/repositories/assets'
import type { AssetFilePort } from '../src/repositories/assets'
import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import { webSha256 } from '../src/sync/sha256'

import { describe, expect, it } from 'vitest'

function fakePort(): { port: AssetFilePort; files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    port: {
      async writeBytes(relPath, bytes) {
        files.set(relPath, bytes)
      },
      async deleteBytes(relPath) {
        files.delete(relPath)
      },
    },
  }
}

describe('T238 移动端图片仓储', () => {
  it('新增首图自动缩略图：落文件、算校验和、写资产行与 asset 日志', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, '2026-01-01T00:00:00.000Z')
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Kubek' } })
      const { port, files } = fakePort()
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

      const asset = await addAsset(db, port, {
        productId: created.productId,
        deviceId: identity.device_id,
        fileName: 'photo.PNG',
        bytes,
        now: '2026-03-03T08:00:00.000Z',
      })

      expect(asset.file_path).toBe(assetRelPath(created.productId, asset.asset_id, 'png'))
      expect(asset.checksum).toBe(webSha256(bytes))
      expect(asset.size).toBe(4)
      expect(asset.is_thumbnail).toBe(true)
      expect(asset.sort_order).toBe(0)
      expect(files.get(asset.file_path ?? '')).toBe(bytes)

      const logs = await db.query("SELECT * FROM change_logs WHERE entity_type = 'asset'")
      expect(logs).toHaveLength(1)
      expect(logs[0]).toMatchObject({
        entity_id: asset.asset_id,
        field: 'file_path',
        action: 'create',
        source: 'mobile',
        device_id: identity.device_id,
      })

      const second = await addAsset(db, port, {
        productId: created.productId,
        deviceId: identity.device_id,
        fileName: 'b.jpg',
        bytes: new Uint8Array([1, 2, 3]),
      })
      expect(second.is_thumbnail).toBe(false)
      expect(second.sort_order).toBe(1)
    } finally {
      close()
    }
  })

  it('拒绝不支持的类型与不存在商品', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Lampa' } })
      const { port, files } = fakePort()

      await expect(
        addAsset(db, port, {
          productId: created.productId,
          deviceId: identity.device_id,
          fileName: 'clip.gif',
          bytes: new Uint8Array([1]),
        }),
      ).rejects.toThrow('不支持的图片类型')
      expect(files.size).toBe(0)

      await expect(
        addAsset(db, port, {
          productId: 'prod_missing',
          deviceId: identity.device_id,
          fileName: 'a.png',
          bytes: new Uint8Array([1]),
        }),
      ).rejects.toThrow()

      expect(extensionOf('no-ext')).toBe('')
    } finally {
      close()
    }
  })

  it('删除图片：墓碑行、缩略图顺延、物理删文件并写 delete 日志', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      const created = await createProduct(db, { deviceId: identity.device_id, input: { name: 'Kask' } })
      const { port, files } = fakePort()
      const first = await addAsset(db, port, {
        productId: created.productId,
        deviceId: identity.device_id,
        fileName: 'a.png',
        bytes: new Uint8Array([1, 1]),
      })
      const second = await addAsset(db, port, {
        productId: created.productId,
        deviceId: identity.device_id,
        fileName: 'b.webp',
        bytes: new Uint8Array([2, 2]),
      })

      await removeAsset(db, port, { assetId: first.asset_id, deviceId: identity.device_id, now: '2026-03-04T09:00:00.000Z' })

      const rows = await db.query('SELECT * FROM assets ORDER BY sort_order')
      expect(rows).toHaveLength(2)
      expect(rows[0].deleted_at).toBe('2026-03-04T09:00:00.000Z')
      expect(Number(rows[1].is_thumbnail)).toBe(1)
      expect(files.has(first.file_path ?? '')).toBe(false)
      expect(files.has(second.file_path ?? '')).toBe(true)

      const logs = await db.query("SELECT * FROM change_logs WHERE entity_type = 'asset' AND action = 'delete'")
      expect(logs).toHaveLength(1)
      expect(logs[0].entity_id).toBe(first.asset_id)
      expect(logs[0].source).toBe('mobile')

      // 重复删除幂等：不再写第二条 delete 日志。
      await removeAsset(db, port, { assetId: first.asset_id, deviceId: identity.device_id })
      expect(
        await db.query("SELECT * FROM change_logs WHERE entity_type = 'asset' AND action = 'delete'"),
      ).toHaveLength(1)
    } finally {
      close()
    }
  })
})
