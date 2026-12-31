import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { readAllegroPack } from '@allegro/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { exportPack, packFileName } from '../electron/services/packExportService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
const DEVICE = 'dev_test'

interface ZipLike {
  files: Record<string, { dir: boolean }>
  file(name: string, content: string): unknown
  generateAsync(options: { type: 'uint8array' }): Promise<Uint8Array>
}

interface ZipStatic {
  loadAsync(bytes: Uint8Array): Promise<ZipLike>
}

/** `jszip` 只是 `@allegro/core` 的依赖，测试里借 core 的解析路径加载，避免给 desktop 新增依赖。 */
function loadJSZip(): ZipStatic {
  const requireFromHere = createRequire(import.meta.url)
  const requireFromCore = createRequire(requireFromHere.resolve('@allegro/core'))
  return requireFromCore('jszip') as ZipStatic
}

let dir = ''
let userData = ''
let db: DatabaseSync
let seq = 0

function seedProfiles(): void {
  const insert = (table: string, id: string, name: string) =>
    db.prepare(`INSERT INTO ${table} (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`).run(
      id,
      name,
      NOW,
      NOW,
    )
  insert('manufacturer_profiles', 'mp_1', 'Producent')
  insert('responsible_person_profiles', 'rp_1', 'Osoba odpowiedzialna')
}

function seedReadyProduct(overrides: { sygnatura?: string; deletedAt?: string | null; status?: string } = {}): string {
  const productId = `prod_${(seq += 1)}`
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, name, category_id, category_path, offer_product_mode, gtin, brand, condition,
       manufacturer_code, price_minor, stock, description, description_language, safety_info,
       safety_info_confirmed, manufacturer_profile_id, responsible_person_profile_id, category_params,
       listing_settings, product_status, created_at, updated_at, deleted_at)
     VALUES (?, ?, 'Zabawka pakietowa', '259497', 'Dziecko - Zabawki', 'single', '5901234123457', 'MarkaX', 'new',
             'MPN-1', 1999, 4, 'Opis tekstowy', 'polski', 'Bezpieczny produkt', 1, 'mp_1', 'rp_1', '{}',
             ?, ?, ?, ?, ?)`,
  ).run(
    productId,
    overrides.sygnatura ?? `EXP-P${seq}`,
    JSON.stringify({ delivery_method: 'courier' }),
    overrides.status ?? 'ready',
    NOW,
    NOW,
    overrides.deletedAt ?? null,
  )
  return productId
}

function seedAsset(productId: string, assetId: string): void {
  const targetDir = join(userData, 'assets', productId)
  mkdirSync(targetDir, { recursive: true })
  writeFileSync(join(targetDir, `${assetId}.png`), Buffer.from([1, 2, 3, 4]))
  db.prepare(
    `INSERT INTO assets (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
                         is_ai_generated, needs_ai_watermark, created_at)
     VALUES (?, ?, ?, NULL, ?, 4, 0, 1, 0, 0, ?)`,
  ).run(assetId, productId, `assets/${productId}/${assetId}.png`, 'a'.repeat(64), NOW)
}

function ctx() {
  return { userDataDir: userData, appVersion: '0.1.0', deviceId: DEVICE }
}

function jobCount(): number {
  return Number((db.prepare('SELECT COUNT(*) AS count FROM export_jobs').get() as { count: number }).count)
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-pack-export-'))
  userData = join(dir, 'userData')
  mkdirSync(userData, { recursive: true })
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 3')
  db.exec('COMMIT')
  seedProfiles()
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  db.exec('DELETE FROM export_jobs')
  db.exec('DELETE FROM change_logs')
  db.exec('DELETE FROM assets')
  db.exec('DELETE FROM products')
})

describe('4D 离线包导出（export_type=full）', () => {
  it('生成全量包：manifest 字段、listing_settings、无 change_logs、写 export_jobs', async () => {
    const productId = seedReadyProduct({ sygnatura: 'PACK-001' })
    seedAsset(productId, 'ast_1')
    const targetPath = join(dir, 'full.allegro-pack')

    const result = await exportPack(db, { productIds: [productId], filePath: targetPath, includesAssets: true }, ctx())

    expect(result.export_type).toBe('full')
    expect(result.includes_assets).toBe(true)
    expect(result.asset_count).toBe(1)
    expect(result.record_count).toBe(4) // 1 商品 + 1 资产 + 2 档案
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(result.size).toBeGreaterThan(0)

    const read = await readAllegroPack(new Uint8Array(readFileSync(targetPath)))
    expect(read.checksum_ok).toBe(true)
    expect(read.manifest.format).toBe('allegro-pack')
    expect(read.manifest.export_type).toBe('full')
    expect(read.manifest.base_last_seq).toBe(0)
    expect(read.manifest.includes_assets).toBe(true)
    expect(read.manifest.record_count).toBe(4)
    expect(read.manifest.checksum).toMatch(/^[0-9a-f]{64}$/)

    const payload = read.payload as Record<string, unknown>
    expect('change_logs' in payload).toBe(false)
    const products = payload.products as Array<Record<string, unknown>>
    expect(products).toHaveLength(1)
    expect(products[0]?.listing_settings).toEqual({ delivery_method: 'courier' })
    expect(products[0]?.category_params).toEqual({})
    const assets = payload.assets as Array<Record<string, unknown>>
    expect(assets).toHaveLength(1)
    expect('file_path' in assets[0]!).toBe(false)

    // 商品状态不因离线包导出改变
    const product = db.prepare('SELECT product_status FROM products WHERE product_id = ?').get(productId) as {
      product_status: string
    }
    expect(product.product_status).toBe('ready')

    const job = db.prepare('SELECT * FROM export_jobs').get() as Record<string, unknown>
    expect(job.status).toBe('succeeded')
    expect(job.file_path).toBe(targetPath)
    expect(String(job.file_name)).toBe('full.allegro-pack')
    expect(job.template_id).toBeNull()
    const snapshot = JSON.parse(String(job.validation_snapshot)) as Record<string, unknown>
    expect(snapshot.export_kind).toBe('pack')
    expect(snapshot.includes_assets).toBe(true)
    expect(snapshot.record_count).toBe(4)
    expect(snapshot.asset_count).toBe(1)
    expect(snapshot.sha256).toBe(result.sha256)
  })

  it('includes_assets=false：只带元数据，包内无二进制，校验和仍通过', async () => {
    const productId = seedReadyProduct({ sygnatura: 'PACK-002' })
    seedAsset(productId, 'ast_2')
    const targetPath = join(dir, 'meta.allegro-pack')

    const result = await exportPack(db, { productIds: [productId], filePath: targetPath, includesAssets: false }, ctx())
    expect(result.includes_assets).toBe(false)

    const bytes = new Uint8Array(readFileSync(targetPath))
    const zip = await loadJSZip().loadAsync(bytes)
    expect(Object.keys(zip.files).some((path) => path.startsWith('assets/'))).toBe(false)

    const read = await readAllegroPack(bytes)
    expect(read.manifest.includes_assets).toBe(false)
    expect(read.checksum_ok).toBe(true)
    const payload = read.payload as Record<string, unknown>
    const assets = payload.assets as Array<Record<string, unknown>>
    expect(assets).toHaveLength(1)
    expect(assets[0]?.asset_id).toBe('ast_2')
    expect('file_path' in assets[0]!).toBe(false)

    const job = db.prepare('SELECT validation_snapshot FROM export_jobs').get() as { validation_snapshot: string }
    expect((JSON.parse(job.validation_snapshot) as { includes_assets: boolean }).includes_assets).toBe(false)
  })

  it('篡改 payload 后读回 checksum_ok=false', async () => {
    const productId = seedReadyProduct({ sygnatura: 'PACK-003' })
    const targetPath = join(dir, 'tamper.allegro-pack')
    await exportPack(db, { productIds: [productId], filePath: targetPath, includesAssets: false }, ctx())

    const zip = await loadJSZip().loadAsync(new Uint8Array(readFileSync(targetPath)))
    zip.file('payload.json', '{"products":[]}')
    const tampered = await zip.generateAsync({ type: 'uint8array' })

    const read = await readAllegroPack(tampered)
    expect(read.checksum_ok).toBe(false)
  })

  it('已删除或非 ready 商品被阻断：不产文件、不建任务', async () => {
    const deleted = seedReadyProduct({ sygnatura: 'PACK-004', deletedAt: NOW })
    const draft = seedReadyProduct({ sygnatura: 'PACK-005', status: 'draft' })
    const targetPath = join(dir, 'blocked.allegro-pack')

    await expect(
      exportPack(db, { productIds: [deleted, draft], filePath: targetPath, includesAssets: false }, ctx()),
    ).rejects.toMatchObject({ code: 'EXPORT_VALIDATION_FAILED' })
    expect(jobCount()).toBe(0)
    expect(existsSync(targetPath)).toBe(false)
  })

  it('混有本地与 URL-only 资产：只打包本地文件，跳过 URL 资产并记入任务快照', async () => {
    const productId = seedReadyProduct({ sygnatura: 'PACK-006' })
    seedAsset(productId, 'ast_local')
    db.prepare(
      `INSERT INTO assets (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
                           is_ai_generated, needs_ai_watermark, created_at)
       VALUES ('ast_url', ?, NULL, 'https://example.com/a.png', NULL, NULL, 1, 0, 1, 0, ?)`,
    ).run(productId, NOW)

    const withAssets = join(dir, 'mixed-full.allegro-pack')
    const result = await exportPack(
      db,
      { productIds: [productId], filePath: withAssets, includesAssets: true },
      ctx(),
    )
    expect(result.skipped_url_assets).toBe(1)
    expect(result.asset_count).toBe(1)
    expect(result.record_count).toBe(4) // 1 商品 + 1 本地资产 + 2 档案

    const readWithBytes = await readAllegroPack(new Uint8Array(readFileSync(withAssets)))
    expect(readWithBytes.checksum_ok).toBe(true)
    const assetsWithBytes = readWithBytes.payload.assets as Array<Record<string, unknown>>
    expect(assetsWithBytes.map((asset) => asset.asset_id)).toEqual(['ast_local'])

    const job = db.prepare('SELECT status, validation_snapshot FROM export_jobs').get() as {
      status: string
      validation_snapshot: string
    }
    expect(job.status).toBe('succeeded')
    const snapshot = JSON.parse(job.validation_snapshot) as Record<string, unknown>
    expect(snapshot.skipped_url_assets).toBe(1)
    expect(snapshot.asset_count).toBe(1)
    expect(snapshot.record_count).toBe(4)

    // includes_assets=false 时资产集合同样只含本地文件
    const metaPath = join(dir, 'mixed-meta.allegro-pack')
    const metaResult = await exportPack(
      db,
      { productIds: [productId], filePath: metaPath, includesAssets: false },
      ctx(),
    )
    expect(metaResult.skipped_url_assets).toBe(1)
    expect(metaResult.asset_count).toBe(1)
    const readMeta = await readAllegroPack(new Uint8Array(readFileSync(metaPath)))
    expect(readMeta.checksum_ok).toBe(true)
    const metaAssets = readMeta.payload.assets as Array<Record<string, unknown>>
    expect(metaAssets.map((asset) => asset.asset_id)).toEqual(['ast_local'])
  })

  it('文件名按 allegro_pack_YYYYMMDD_HHmm.allegro-pack', () => {
    expect(packFileName(new Date(2026, 2, 4, 5, 6, 7))).toBe('allegro_pack_20260304_0506.allegro-pack')
  })
})
