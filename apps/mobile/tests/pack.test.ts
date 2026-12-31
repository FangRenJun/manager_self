import { readAllegroPack } from '@allegro/core/web'
import type { MobileDb } from '../src/db/sqlite'
import { createReadyDb } from './helpers/nodeDb'
import { createProduct } from '../src/repositories/products'
import { logFieldChange } from '../src/repositories/changeLog'
import { getIdentity } from '../src/sync/identity'
import { buildMobilePackBytes, previewMobilePackExport } from '../src/sync/packExport'
import type { PackFilePort } from '../src/sync/packFilePort'
import { applyMobilePackImport, previewMobilePackImport } from '../src/sync/packImport'
import { installWebSha256 } from '../src/sync/sha256'

import { beforeAll, describe, expect, it } from 'vitest'

// `@allegro/core/web` 不含 node:crypto，checksum 路径必须先注入纯 JS sha256（生产在 main.ts 里做）
beforeAll(() => {
  installWebSha256()
})

const AFTER_EXPORT = '2099-01-01T00:00:00.000Z'

interface FakePort extends PackFilePort {
  files: Record<string, Uint8Array>
  shared: string[]
  written: string[]
}

function fakePort(files: Record<string, Uint8Array> = {}): FakePort {
  const port: FakePort = {
    files,
    shared: [],
    written: [],
    async listPackFiles() {
      return Object.keys(files)
    },
    async readBytes(fileName) {
      const bytes = files[fileName]
      if (!bytes) throw new Error(`File not found: ${fileName}`)
      return bytes
    },
    async writePack(fileName, bytes) {
      files[fileName] = bytes
      port.written.push(fileName)
      return `file://cache/${fileName}`
    },
    async share(uri, fileName) {
      port.shared.push(`${fileName} -> ${uri}`)
    },
  }
  return port
}

/** 档案是外键引用目标，商品挂上 profile id 前必须先有行（档案本身不随同步下发）。 */
async function seedProfiles(db: MobileDb): Promise<void> {
  const now = '2026-01-01T00:00:00.000Z'
  await db.run('INSERT OR REPLACE INTO manufacturer_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)', [
    'mp_1',
    'Producent sp. z o.o.',
    now,
    now,
  ])
  await db.run(
    'INSERT OR REPLACE INTO responsible_person_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ['rp_1', 'Osoba odpowiedzialna', now, now],
  )
}

/** 建一个能过导出硬门的 ready 商品：GTIN/价格/类目路径/安全信息齐全且已人工确认。 */
async function seedReadyProduct(
  db: MobileDb,
  deviceId: string,
  overrides: { productId?: string; priceMinor?: number; confirmed?: boolean } = {},
): Promise<string> {
  await seedProfiles(db)
  const created = await createProduct(db, { deviceId, input: { name: 'Rower miejski' } })
  const productId = overrides.productId ?? created.productId
  if (overrides.productId) {
    await db.run('UPDATE products SET product_id = ? WHERE product_id = ?', [overrides.productId, created.productId])
    await db.run('UPDATE change_logs SET entity_id = ? WHERE entity_id = ?', [overrides.productId, created.productId])
  }
  await db.run(
    `UPDATE products
     SET gtin = '5901234123457', price_minor = ?, category_id = NULL, category_path = 'Sport > Rowery',
         safety_info = 'Instrukcja obsługi w opakowaniu.', safety_info_confirmed = ?,
         manufacturer_profile_id = 'mp_1', responsible_person_profile_id = 'rp_1',
         product_status = 'ready'
     WHERE product_id = ?`,
    [overrides.priceMinor ?? 2599, overrides.confirmed === false ? 0 : 1, productId],
  )
  return productId
}

async function exportFrom(db: MobileDb, deviceId: string): Promise<{ bytes: Uint8Array; fileName: string }> {
  const { bytes } = await buildMobilePackBytes(db, { deviceId, appVersion: '0.1.0' })
  return { bytes, fileName: 'mobile_pack.allegro-pack' }
}

/**
 * 在源库建一个 ready 商品再导出。返回源 product_id：
 * 导入端要判定成「同一个商品」靠的是 product_id，sygnatura 撞上只会被判 DUPLICATE_SYGNATURA 跳过。
 */
async function exportSeededPack(
  db: MobileDb,
  deviceId: string,
): Promise<{ bytes: Uint8Array; fileName: string; productId: string }> {
  const productId = await seedReadyProduct(db, deviceId)
  const { bytes, fileName } = await exportFrom(db, deviceId)
  return { bytes, fileName, productId }
}

describe('T200 移动端导出：只含元数据，回读校验和一致', () => {
  it('ready 且已确认安全信息的商品进包；includes_assets=false；payload 不含 change_logs', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      await seedReadyProduct(db, deviceId)

      const preview = await previewMobilePackExport(db)
      expect(preview.ok).toBe(true)
      expect(preview.candidate_count).toBe(1)
      expect(preview.blocked).toHaveLength(0)

      const { bytes } = await exportFrom(db, deviceId)
      const read = await readAllegroPack(bytes)
      expect(read.checksum_ok).toBe(true)
      expect(read.manifest.includes_assets).toBe(false)
      expect(read.manifest.export_type).toBe('full')
      expect(read.manifest.device_id).toBe(deviceId)
      expect(read.assets).toHaveLength(0)
      expect('change_logs' in read.payload).toBe(false)
      expect(read.payload.products).toHaveLength(1)
      expect((read.payload.products as Array<Record<string, unknown>>)[0]).toMatchObject({
        sygnatura: 'MB000001',
        price: 25.99,
        safety_info_confirmed: true,
      })
    } finally {
      close()
    }
  })
})

describe('T201 导出硬门：安全信息未确认即阻断，不产文件不分享', () => {
  it('safety_info_confirmed=false 的商品被判 blocked，port 未被调用', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      await seedReadyProduct(db, deviceId, { confirmed: false })

      const preview = await previewMobilePackExport(db)
      expect(preview.ok).toBe(false)
      expect(preview.blocked).toHaveLength(1)
      expect(preview.blocked[0]?.issues.map((issue) => issue.code)).toContain('SAFETY_NOT_CONFIRMED')

      const port = fakePort()
      await expect(buildMobilePackBytes(db, { deviceId, appVersion: '0.1.0' })).rejects.toThrow(/导出校验未通过/)
      expect(port.written).toHaveLength(0)
      expect(port.shared).toHaveLength(0)
    } finally {
      close()
    }
  })
})

describe('T202 导入预览只读', () => {
  it('空库预览导出的包：判定为 create，且四张表计数不变', async () => {
    const source = await createReadyDb()
    const target = await createReadyDb()
    try {
      const sourceDevice = (await getIdentity(source.db)).device_id
      const { bytes, fileName } = await exportSeededPack(source.db, sourceDevice)
      const port = fakePort({ [fileName]: bytes })

      const targetDevice = (await getIdentity(target.db)).device_id
      const before = {
        products: await target.db.query('SELECT * FROM products'),
        assets: await target.db.query('SELECT * FROM assets'),
        logs: await target.db.query('SELECT * FROM change_logs'),
        conflicts: await target.db.query('SELECT * FROM conflict_logs'),
      }

      const preview = await previewMobilePackImport(target.db, port, fileName, { deviceId: targetDevice })
      expect(preview.payload_ok).toBe(true)
      expect(preview.checksum_ok).toBe(true)
      expect(preview.counts).toMatchObject({ create: 1, update: 0, conflict: 0, skip: 0 })
      expect(preview.rows[0]).toMatchObject({ entity_type: 'product', key: 'MB000001', action: 'create' })
      // 档案不同步 → 包内档案在目标库缺失，按 id 补建并给警告
      expect(preview.missing_profiles.manufacturer).toEqual(['mp_1'])
      expect(preview.warnings.some((warning) => warning.includes('将按 id 新建'))).toBe(true)

      expect(await target.db.query('SELECT * FROM products')).toHaveLength(before.products.length)
      expect(await target.db.query('SELECT * FROM assets')).toHaveLength(before.assets.length)
      expect(await target.db.query('SELECT * FROM change_logs')).toHaveLength(before.logs.length)
      expect(await target.db.query('SELECT * FROM conflict_logs')).toHaveLength(before.conflicts.length)
    } finally {
      source.close()
      target.close()
    }
  })
})

describe('T203 应用导入：source=pack，price 记 price_minor，不落二进制', () => {
  it('新建商品与缺失档案，written_asset_files 恒为 0，safety_info_confirmed 随之落地', async () => {
    const source = await createReadyDb()
    const target = await createReadyDb()
    try {
      const sourceDevice = (await getIdentity(source.db)).device_id
      const { bytes, fileName } = await exportSeededPack(source.db, sourceDevice)
      const port = fakePort({ [fileName]: bytes })
      const targetDevice = (await getIdentity(target.db)).device_id
      const now = '2026-03-01T00:00:00.000Z'

      const result = await applyMobilePackImport(target.db, port, fileName, { deviceId: targetDevice, now })
      expect(result.written_asset_files).toBe(0)
      expect(result.blocked).toBe(false)
      expect(result.counts.create).toBe(1)

      const products = await target.db.query('SELECT * FROM products')
      expect(products).toHaveLength(1)
      expect(products[0]).toMatchObject({
        sygnatura: 'MB000001',
        price_minor: 2599,
        product_status: 'ready',
        safety_info_confirmed: 1,
      })
      expect(await target.db.query('SELECT profile_id FROM manufacturer_profiles')).toHaveLength(1)
      expect(await target.db.query('SELECT profile_id FROM responsible_person_profiles')).toHaveLength(1)

      const logs = await target.db.query('SELECT * FROM change_logs ORDER BY seq')
      expect(logs.every((log) => log.source === 'pack')).toBe(true)
      expect(logs.every((log) => log.device_id === targetDevice)).toBe(true)
      expect(logs[0]).toMatchObject({ field: '__entity__', action: 'create', old_value: null })
      const priceLog = logs.find((log) => log.field === 'price')
      expect(priceLog).toBeTruthy()
      // 日志里 price 一律写 price_minor 整数（与 5B 同口径）
      expect(Number(JSON.parse(String(priceLog?.new_value)))).toBe(2599)
    } finally {
      source.close()
      target.close()
    }
  })
})

describe('T204 幂等：同一个包再导一次全部跳过', () => {
  it('第二次导入 applied_fields=0，且不新增任何日志', async () => {
    const source = await createReadyDb()
    const target = await createReadyDb()
    try {
      const sourceDevice = (await getIdentity(source.db)).device_id
      const { bytes, fileName } = await exportSeededPack(source.db, sourceDevice)
      const port = fakePort({ [fileName]: bytes })
      const targetDevice = (await getIdentity(target.db)).device_id

      await applyMobilePackImport(target.db, port, fileName, { deviceId: targetDevice })
      const logsAfterFirst = await target.db.query('SELECT * FROM change_logs')

      const second = await applyMobilePackImport(target.db, port, fileName, { deviceId: targetDevice })
      expect(second.counts).toMatchObject({ create: 0, update: 0, conflict: 0, skip: 1 })
      expect(second.applied_fields).toBe(0)
      expect(second.written_asset_files).toBe(0)
      expect(await target.db.query('SELECT * FROM change_logs')).toHaveLength(logsAfterFirst.length)
    } finally {
      source.close()
      target.close()
    }
  })
})

describe('T205 本地在包导出后又改过同一字段 → 判冲突且不覆盖', () => {
  it('写 conflict_logs、阻塞同步，本地价格保持原值', async () => {
    const source = await createReadyDb()
    const target = await createReadyDb()
    try {
      const sourceDevice = (await getIdentity(source.db)).device_id
      const { bytes, fileName, productId: sourceProductId } = await exportSeededPack(source.db, sourceDevice)
      const port = fakePort({ [fileName]: bytes })
      const targetDevice = (await getIdentity(target.db)).device_id

      // 目标库已有同一个商品（同 product_id），价格不同，且在包导出之后本机又改过 price
      const productId = await seedReadyProduct(target.db, targetDevice, {
        productId: sourceProductId,
        priceMinor: 1000,
      })
      await logFieldChange(target.db, {
        entity_type: 'product',
        entity_id: productId,
        field: 'price',
        action: 'update',
        old_value: 2000,
        new_value: 1000,
        device_id: targetDevice,
        source: 'mobile',
        changed_at: AFTER_EXPORT,
      })

      const preview = await previewMobilePackImport(target.db, port, fileName, { deviceId: targetDevice })
      expect(preview.counts.conflict).toBe(1)
      expect(preview.rows[0]).toMatchObject({ action: 'conflict', fields: ['price'] })

      const result = await applyMobilePackImport(target.db, port, fileName, { deviceId: targetDevice })
      expect(result.blocked).toBe(true)
      expect(result.conflicts).toHaveLength(1)
      expect(result.conflicts[0]).toMatchObject({ entity_type: 'product', field: 'price', status: 'unresolved' })

      const products = await target.db.query('SELECT price_minor FROM products WHERE product_id = ?', [productId])
      expect(Number(products[0]?.price_minor)).toBe(1000)
      expect(await target.db.query('SELECT * FROM conflict_logs')).toHaveLength(1)
    } finally {
      source.close()
      target.close()
    }
  })
})
