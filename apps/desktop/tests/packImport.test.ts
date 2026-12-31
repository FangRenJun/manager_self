import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { readAllegroPack } from '@allegro/core'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { exportPack } from '../electron/services/packExportService'
import { applyPackImport, previewPackImport } from '../electron/services/packImportService'
import { logFieldChange } from '../electron/services/logService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
/** 晚于任何 manifest.created_at，用来制造「本地在包导出后又改过」的分歧。 */
const AFTER_EXPORT = '2099-01-01T00:00:00.000Z'
const SOURCE_DEVICE = 'dev_source'
const TARGET_DEVICE = 'dev_target'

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
let source: DatabaseSync
let target: DatabaseSync
let seq = 0

function makeDb(name: string): DatabaseSync {
  const db = new DatabaseSync(join(dir, name))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 3')
  db.exec('COMMIT')
  const insert = (table: string, id: string, label: string) =>
    db.prepare(`INSERT INTO ${table} (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`).run(id, label, NOW, NOW)
  insert('manufacturer_profiles', 'mp_1', 'Producent')
  insert('responsible_person_profiles', 'rp_1', 'Osoba odpowiedzialna')
  return db
}

function seedReadyProduct(db: DatabaseSync, overrides: { sygnatura?: string; name?: string; priceMinor?: number } = {}): string {
  const productId = `prod_${(seq += 1)}`
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, name, category_id, category_path, offer_product_mode, gtin, brand, condition,
       manufacturer_code, price_minor, stock, description, description_language, safety_info,
       safety_info_confirmed, manufacturer_profile_id, responsible_person_profile_id, category_params,
       listing_settings, product_status, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, '259497', 'Dziecko - Zabawki', 'single', '5901234123457', 'MarkaX', 'new',
             'MPN-1', ?, 4, 'Opis tekstowy', 'polski', 'Bezpieczny produkt', 1, 'mp_1', 'rp_1', '{}',
             '{"delivery_method":"courier"}', 'ready', ?, ?, NULL)`,
  ).run(
    productId,
    overrides.sygnatura ?? `IMP-P${seq}`,
    overrides.name ?? 'Zabawka pakietowa',
    overrides.priceMinor ?? 1999,
    NOW,
    NOW,
  )
  return productId
}

function seedAsset(db: DatabaseSync, productId: string, assetId: string): void {
  const targetDir = join(userData, 'assets', productId)
  mkdirSync(targetDir, { recursive: true })
  writeFileSync(join(targetDir, `${assetId}.png`), Buffer.from([1, 2, 3, 4]))
  db.prepare(
    `INSERT INTO assets (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
                         is_ai_generated, needs_ai_watermark, created_at)
     VALUES (?, ?, ?, NULL, ?, 4, 0, 1, 0, 0, ?)`,
  ).run(assetId, productId, `assets/${productId}/${assetId}.png`, 'a'.repeat(64), NOW)
}

function sourceCtx() {
  return { userDataDir: userData, appVersion: '0.1.0', deviceId: SOURCE_DEVICE }
}

function targetCtx(now = AFTER_EXPORT) {
  return { userDataDir: userData, deviceId: TARGET_DEVICE, now }
}

async function exportFromSource(productIds: string[], fileName: string, includesAssets: boolean): Promise<string> {
  const filePath = join(dir, fileName)
  await exportPack(source, { productIds, filePath, includesAssets }, sourceCtx())
  return filePath
}

function countOf(db: DatabaseSync, table: string): number {
  return Number((db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count)
}

function changeLogSources(db: DatabaseSync): string[] {
  const rows = db.prepare('SELECT source FROM change_logs ORDER BY seq').all() as Array<{ source: string }>
  return rows.map((row) => row.source)
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-pack-import-'))
  userData = join(dir, 'userData')
  mkdirSync(userData, { recursive: true })
  source = makeDb('source.sqlite')
  target = makeDb('target.sqlite')
})

afterAll(() => {
  source.close()
  target.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  for (const db of [source, target]) {
    db.exec('DELETE FROM conflict_logs')
    db.exec('DELETE FROM change_logs')
    db.exec('DELETE FROM export_jobs')
    db.exec('DELETE FROM assets')
    db.exec('DELETE FROM products')
  }
})

describe('T183 离线包契约校验拒绝导入', () => {
  it('篡改 payload → checksum_ok=false，预览报 PACK_CHECKSUM_MISMATCH 且 apply 抛 PACK_IMPORT_BLOCKED', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-001' })
    const packed = await exportFromSource([productId], 'tamper.allegro-pack', false)

    const zip = await loadJSZip().loadAsync(new Uint8Array(readFileSync(packed)))
    zip.file('payload.json', '{"products":[]}')
    const tamperedPath = join(dir, 'tampered.allegro-pack')
    writeFileSync(tamperedPath, Buffer.from(await zip.generateAsync({ type: 'uint8array' })))

    const preview = await previewPackImport(target, tamperedPath, targetCtx())
    expect(preview.checksum_ok).toBe(false)
    expect(preview.errors.map((issue) => issue.code)).toContain('PACK_CHECKSUM_MISMATCH')
    await expect(applyPackImport(target, tamperedPath, targetCtx())).rejects.toMatchObject({
      code: 'PACK_IMPORT_BLOCKED',
    })
  })

  it('payload 含 change_logs → PACK_PAYLOAD_INVALID', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-002' })
    const packed = await exportFromSource([productId], 'withlogs.allegro-pack', false)

    const read = await readAllegroPack(new Uint8Array(readFileSync(packed)))
    const zip = await loadJSZip().loadAsync(new Uint8Array(readFileSync(packed)))
    zip.file('payload.json', JSON.stringify({ ...read.payload, change_logs: [] }))
    const forgedPath = join(dir, 'forged.allegro-pack')
    writeFileSync(forgedPath, Buffer.from(await zip.generateAsync({ type: 'uint8array' })))

    const preview = await previewPackImport(target, forgedPath, targetCtx())
    expect(preview.errors.map((issue) => issue.code)).toContain('PACK_PAYLOAD_INVALID')
    expect(preview.payload_ok).toBe(false)
  })

  it('文件不存在 / 不是 ZIP → 结构性错误，不抛未捕获异常', async () => {
    const missing = await previewPackImport(target, join(dir, 'nope.allegro-pack'), targetCtx())
    expect(missing.manifest).toBeNull()
    expect(missing.errors.map((issue) => issue.code)).toEqual(['PACK_FILE_MISSING'])

    const notZip = join(dir, 'notzip.allegro-pack')
    writeFileSync(notZip, Buffer.from('这不是离线包'))
    const broken = await previewPackImport(target, notZip, targetCtx())
    expect(broken.manifest).toBeNull()
    expect(broken.errors.map((issue) => issue.code)).toEqual(['PACK_STRUCTURE_INVALID'])
  })
})

describe('T184 预览只读', () => {
  it('预览不写库：商品、日志、冲突计数前后一致', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-010' })
    seedAsset(source, productId, 'ast_10')
    const packed = await exportFromSource([productId], 'readonly.allegro-pack', true)

    const existing = seedReadyProduct(target, { sygnatura: 'IMP-LOCAL' })
    const before = {
      products: countOf(target, 'products'),
      assets: countOf(target, 'assets'),
      logs: countOf(target, 'change_logs'),
      conflicts: countOf(target, 'conflict_logs'),
    }

    const preview = await previewPackImport(target, packed, targetCtx())
    expect(preview.payload_ok).toBe(true)
    expect(preview.counts.create).toBe(2) // 1 商品 + 1 图片
    expect(preview.rows.map((row) => row.action)).toEqual(['create', 'create'])
    expect(preview.assets).toEqual({ total: 1, in_pack: 1, url_only: 0 })

    expect(countOf(target, 'products')).toBe(before.products)
    expect(countOf(target, 'assets')).toBe(before.assets)
    expect(countOf(target, 'change_logs')).toBe(before.logs)
    expect(countOf(target, 'conflict_logs')).toBe(before.conflicts)
    expect(target.prepare('SELECT product_id FROM products WHERE product_id = ?').get(productId)).toBeUndefined()
    expect(existing).toBeTruthy()
  })
})

describe('T185 导入新商品写 source=pack 日志', () => {
  it('create 落库、价格按 price_minor、日志全为 pack 且无包内历史日志', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-020', name: 'Nowa zabawka', priceMinor: 2599 })
    seedAsset(source, productId, 'ast_20')
    const packed = await exportFromSource([productId], 'create.allegro-pack', true)

    // 源库自己的导出日志不应出现在目标库
    logFieldChange(source, {
      entity_type: 'product',
      entity_id: productId,
      field: 'name',
      action: 'update',
      old_value: 'x',
      new_value: 'Nowa zabawka',
      device_id: SOURCE_DEVICE,
      source: 'desktop',
      changed_at: NOW,
    })
    expect(countOf(source, 'change_logs')).toBeGreaterThan(0)

    const result = await applyPackImport(target, packed, targetCtx())
    expect(result.counts.create).toBe(2)
    expect(result.written_asset_files).toBe(1)
    expect(result.blocked).toBe(false)

    const product = target.prepare('SELECT * FROM products WHERE product_id = ?').get(productId) as Record<string, unknown>
    expect(product.sygnatura).toBe('IMP-020')
    expect(product.name).toBe('Nowa zabawka')
    expect(product.price_minor).toBe(2599)
    expect(product.brand).toBe('MarkaX')
    expect(product.product_status).toBe('ready')
    expect(JSON.parse(String(product.listing_settings))).toEqual({ delivery_method: 'courier' })

    // 价格日志写 price_minor 整数，来源一律 pack
    const priceLog = target
      .prepare(`SELECT * FROM change_logs WHERE entity_id = ? AND field = 'price'`)
      .get(productId) as Record<string, unknown>
    expect(Number(priceLog.new_value)).toBe(2599)
    expect(new Set(changeLogSources(target))).toEqual(new Set(['pack']))

    const asset = target.prepare('SELECT * FROM assets WHERE asset_id = ?').get('ast_20') as Record<string, unknown>
    expect(asset.product_id).toBe(productId)
    expect(asset.is_thumbnail).toBe(1)
    expect(String(asset.file_path)).toBe(`assets/${productId}/ast_20.png`)
    expect(existsSync(join(userData, String(asset.file_path)))).toBe(true)
  })
})

describe('T186 与本地一致或单边差异', () => {
  it('完全一致 → skip；仅包侧改动 → update 直接采纳', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-030', priceMinor: 1999 })
    const packed = await exportFromSource([productId], 'same.allegro-pack', false)

    // 目标库有同 id、同值的商品 → 预览判 UNCHANGED
    seedReadyProduct(target, { sygnatura: 'IMP-030' })
    target.prepare('UPDATE products SET product_id = ? WHERE sygnatura = ?').run(productId, 'IMP-030')
    const unchanged = await previewPackImport(target, packed, targetCtx())
    expect(unchanged.rows).toHaveLength(1)
    expect(unchanged.rows[0]).toMatchObject({ action: 'skip', fields: [] })
    expect(unchanged.rows[0]?.reason).toContain('与本地一致')

    // 源库改价后重新导出 → 目标库无本地改动，直接采纳
    source.prepare('UPDATE products SET price_minor = 3499 WHERE product_id = ?').run(productId)
    const changed = await exportFromSource([productId], 'changed.allegro-pack', false)
    const preview = await previewPackImport(target, changed, targetCtx())
    expect(preview.rows[0]).toMatchObject({ action: 'update', fields: ['price'] })

    const result = await applyPackImport(target, changed, targetCtx())
    expect(result.counts.update).toBe(1)
    expect(result.applied_fields).toBe(1)
    const row = target.prepare('SELECT price_minor FROM products WHERE product_id = ?').get(productId) as { price_minor: number }
    expect(row.price_minor).toBe(3499)
  })
})

describe('T187 本地在导出后改过同一字段 → 冲突并阻塞', () => {
  it('落 conflict_logs、不覆盖本地值、blocked=true', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-040', priceMinor: 1999 })
    seedReadyProduct(target, { sygnatura: 'IMP-040' })
    target.prepare('UPDATE products SET product_id = ? WHERE sygnatura = ?').run(productId, 'IMP-040')

    source.prepare('UPDATE products SET price_minor = 3499 WHERE product_id = ?').run(productId)
    const packed = await exportFromSource([productId], 'conflict.allegro-pack', false)

    // 目标机在包导出之后也改过 price
    logFieldChange(target, {
      entity_type: 'product',
      entity_id: productId,
      field: 'price',
      action: 'update',
      old_value: 19.99,
      new_value: 2999,
      device_id: TARGET_DEVICE,
      source: 'desktop',
      changed_at: AFTER_EXPORT,
    })
    target.prepare('UPDATE products SET price_minor = 2999 WHERE product_id = ?').run(productId)

    const preview = await previewPackImport(target, packed, targetCtx())
    expect(preview.rows[0]).toMatchObject({ action: 'conflict', fields: ['price'] })

    const result = await applyPackImport(target, packed, targetCtx())
    expect(result.counts.conflict).toBe(1)
    expect(result.blocked).toBe(true)
    expect(result.conflicts).toHaveLength(1)

    const conflict = target.prepare('SELECT * FROM conflict_logs').get() as Record<string, unknown>
    expect(conflict.field).toBe('price')
    expect(conflict.status).toBe('unresolved')
    expect(conflict.remote_device_id).toBe(SOURCE_DEVICE)
    expect(conflict.local_device_id).toBe(TARGET_DEVICE)

    // 冲突字段不被包值覆盖
    const row = target.prepare('SELECT price_minor FROM products WHERE product_id = ?').get(productId) as { price_minor: number }
    expect(row.price_minor).toBe(2999)
  })
})

describe('T188 已删除与重复 EXTERNAL_ID 跳过', () => {
  it('本地软删除 → skip；sygnatura 撞上另一 product_id → skip', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-050' })
    const packed = await exportFromSource([productId], 'skip.allegro-pack', false)

    // 情形一：目标库同 id 但已软删除
    seedReadyProduct(target, { sygnatura: 'IMP-050-DEL' })
    target.prepare('UPDATE products SET product_id = ?, deleted_at = ? WHERE sygnatura = ?').run(productId, NOW, 'IMP-050-DEL')
    const deleted = await previewPackImport(target, packed, targetCtx())
    expect(deleted.rows[0]).toMatchObject({ action: 'skip' })
    expect(deleted.rows[0]?.reason).toContain('本地已删除')

    // 情形二：目标库另一 product_id 已占用同一 sygnatura
    target.exec('DELETE FROM products')
    seedReadyProduct(target, { sygnatura: 'IMP-050' })
    const duplicate = await previewPackImport(target, packed, targetCtx())
    expect(duplicate.rows[0]).toMatchObject({ action: 'skip' })
    expect(duplicate.rows[0]?.reason).toContain('EXTERNAL_ID 与本地另一商品重复')
    expect(countOf(target, 'products')).toBe(1)
  })
})

describe('T189 includes_assets=false 仅导入元数据', () => {
  it('本地不存在的纯文件图片跳过：包内无二进制且无 URL，无法满足建条约束', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-060' })
    seedAsset(source, productId, 'ast_60')
    const packed = await exportFromSource([productId], 'meta.allegro-pack', false)

    const preview = await previewPackImport(target, packed, targetCtx())
    expect(preview.manifest?.includes_assets).toBe(false)
    expect(preview.checksum_ok).toBe(true)
    expect(preview.assets).toEqual({ total: 1, in_pack: 0, url_only: 0 })
    expect(preview.warnings.join('')).toContain('仅导入资产元数据')
    expect(preview.rows.map((row) => [row.entity_type, row.action])).toEqual([
      ['product', 'create'],
      ['asset', 'skip'],
    ])
    expect(preview.rows[1]?.reason).toContain('包内无二进制且无 URL')

    const result = await applyPackImport(target, packed, targetCtx())
    expect(result.written_asset_files).toBe(0)
    expect(countOf(target, 'assets')).toBe(0)
    expect(countOf(target, 'products')).toBe(1)
  })

  it('本地已存在的图片按元数据更新，不读也不改 file_path', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-061' })
    seedAsset(source, productId, 'ast_61')
    const packed = await exportFromSource([productId], 'meta2.allegro-pack', false)

    seedReadyProduct(target, { sygnatura: 'IMP-061-B' })
    target.prepare('UPDATE products SET product_id = ?, sygnatura = ? WHERE sygnatura = ?').run(productId, 'IMP-061', 'IMP-061-B')
    target.prepare(
      `INSERT INTO assets (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
                           is_ai_generated, needs_ai_watermark, created_at)
       VALUES ('ast_61', ?, 'assets/local/ast_61.png', NULL, 'old', 1, 0, 0, 0, 0, ?)`,
    ).run(productId, NOW)

    const preview = await previewPackImport(target, packed, targetCtx())
    const assetRow = preview.rows.find((row) => row.entity_type === 'asset')
    expect(assetRow?.action).toBe('update')
    expect(assetRow?.fields).toEqual(['checksum', 'size', 'is_thumbnail'])
    expect(preview.rows.find((row) => row.entity_type === 'product')).toMatchObject({ action: 'skip' })

    const result = await applyPackImport(target, packed, targetCtx())
    expect(result.written_asset_files).toBe(0)

    const asset = target.prepare('SELECT * FROM assets WHERE asset_id = ?').get('ast_61') as Record<string, unknown>
    expect(asset.checksum).toBe('a'.repeat(64))
    expect(asset.size).toBe(4)
    expect(asset.is_thumbnail).toBe(1)
    expect(asset.file_path).toBe('assets/local/ast_61.png')
  })
})

describe('T190 导出→改→导入 round-trip', () => {
  it('同一商品往返两次：第二次判 UNCHANGED，不产生新日志', async () => {
    const productId = seedReadyProduct(source, { sygnatura: 'IMP-070' })
    seedAsset(source, productId, 'ast_70')
    const first = await exportFromSource([productId], 'rt1.allegro-pack', true)

    const imported = await applyPackImport(target, first, targetCtx())
    expect(imported.counts.create).toBe(2)
    const logsAfterFirst = countOf(target, 'change_logs')

    const second = await exportFromSource([productId], 'rt2.allegro-pack', true)
    const preview = await previewPackImport(target, second, targetCtx())
    expect(preview.counts).toMatchObject({ create: 0, update: 0, conflict: 0, skip: 2 })

    const reapplied = await applyPackImport(target, second, targetCtx())
    expect(reapplied.applied_fields).toBe(0)
    expect(countOf(target, 'change_logs')).toBe(logsAfterFirst)
  })
})
