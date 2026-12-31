import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { MAX_ASSET_BYTES } from '@allegro/core'

import {
  addAsset,
  removeAsset,
  reorderAssets,
  setThumbnail,
  updateAssetFlags,
} from '../electron/services/assetWriteService'
import type { AssetContext } from '../electron/services/assetWriteService'
import { createProduct } from '../electron/services/productWriteService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
let dir = ''
let userDataDir = ''
let assetsDir = ''
let ctx: AssetContext

function sourceFile(name: string, bytes = 64): string {
  const path = join(dir, 'sources', name)
  mkdirSync(join(dir, 'sources'), { recursive: true })
  writeFileSync(path, Buffer.alloc(bytes, 1))
  return path
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-asset-'))
  userDataDir = join(dir, 'userData')
  assetsDir = join(userDataDir, 'assets')
  mkdirSync(assetsDir, { recursive: true })
  const db = new DatabaseSync(join(userDataDir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 1')
  db.exec('COMMIT')
  ctx = { db, userDataDir, assetsDir }
})

afterAll(() => {
  ctx.db.close()
  rmSync(dir, { recursive: true, force: true })
})

async function newProduct(name: string): Promise<string> {
  const created = await createProduct(ctx.db, { name, category_id: '259497' }, 'dev')
  return created.productId
}

describe('addAsset', () => {
  it('首图自动为缩略图，写 checksum/size/相对路径', async () => {
    const productId = await newProduct('A')
    const asset = addAsset(
      ctx,
      { productId, sourcePath: sourceFile('a.png'), isAiGenerated: false, needsAiWatermark: false },
      'dev',
    )
    expect(asset.sort_order).toBe(0)
    expect(asset.is_thumbnail).toBe(true)
    expect(asset.file_path).toBe(`assets/${productId}/${asset.asset_id}.png`)
    expect(asset.checksum).toMatch(/^[0-9a-f]{64}$/)
    expect(asset.size).toBe(64)
    expect(existsSync(join(userDataDir, asset.file_path!))).toBe(true)
  })

  it('第二张 sort_order=1 且不是缩略图；删除后新图不复用序号', async () => {
    const productId = await newProduct('B')
    const first = addAsset(ctx, { productId, sourcePath: sourceFile('b1.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    const second = addAsset(ctx, { productId, sourcePath: sourceFile('b2.jpg'), isAiGenerated: true, needsAiWatermark: true }, 'dev')
    expect(second.sort_order).toBe(1)
    expect(second.is_thumbnail).toBe(false)
    expect(second.is_ai_generated).toBe(true)

    removeAsset(ctx, first.asset_id, 'dev')
    const third = addAsset(ctx, { productId, sourcePath: sourceFile('b3.webp'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    expect(third.sort_order).toBe(2)
  })

  it('白名单外扩展名报 ASSET_UNSUPPORTED_TYPE', async () => {
    const productId = await newProduct('C')
    expect(() =>
      addAsset(ctx, { productId, sourcePath: sourceFile('c.gif'), isAiGenerated: false, needsAiWatermark: false }, 'dev'),
    ).toThrowError(/不支持的图片类型/)
  })

  it('正好 20MB 通过，20MB+1 报 ASSET_TOO_LARGE', async () => {
    const productId = await newProduct('D')
    const exact = sourceFile('d.png', MAX_ASSET_BYTES)
    expect(() =>
      addAsset(ctx, { productId, sourcePath: exact, isAiGenerated: false, needsAiWatermark: false }, 'dev'),
    ).not.toThrow()

    const big = sourceFile('d2.png', MAX_ASSET_BYTES + 1)
    expect(() =>
      addAsset(ctx, { productId, sourcePath: big, isAiGenerated: false, needsAiWatermark: false }, 'dev'),
    ).toThrowError(/20MB|上限/)
  })

  it('超过 16 张报 ASSET_LIMIT_EXCEEDED', async () => {
    const productId = await newProduct('E')
    for (let index = 0; index < 16; index += 1) {
      addAsset(ctx, { productId, sourcePath: sourceFile(`e${index}.png`), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    }
    expect(() =>
      addAsset(ctx, { productId, sourcePath: sourceFile('e16.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev'),
    ).toThrowError(/最多/)
  })

  it('URL-only 资产无 file_path/checksum', async () => {
    const productId = await newProduct('F')
    const asset = addAsset(
      ctx,
      { productId, url: 'https://example.com/a.png', isAiGenerated: false, needsAiWatermark: false },
      'dev',
    )
    expect(asset.file_path).toBeNull()
    expect(asset.checksum).toBeNull()
    expect(asset.url).toBe('https://example.com/a.png')
  })
})

describe('缩略图与调序', () => {
  it('删除当前缩略图后由 sort_order 最小者顶替，本地文件被移除且保留墓碑行', async () => {
    const productId = await newProduct('G')
    const first = addAsset(ctx, { productId, sourcePath: sourceFile('g1.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    const second = addAsset(ctx, { productId, sourcePath: sourceFile('g2.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    removeAsset(ctx, first.asset_id, 'dev')

    const rows = ctx.db
      .prepare('SELECT asset_id, is_thumbnail, deleted_at FROM assets WHERE product_id = ? ORDER BY sort_order')
      .all(productId) as Array<{ asset_id: string; is_thumbnail: number; deleted_at: string | null }>
    expect(rows.find((row) => row.asset_id === second.asset_id)?.is_thumbnail).toBe(1)
    expect(existsSync(join(userDataDir, first.file_path!))).toBe(false)
    expect(rows.find((row) => row.asset_id === first.asset_id)?.deleted_at).not.toBeNull()
  })

  it('调序交换成功，非法集合报 ASSET_ORDER_DUPLICATE', async () => {
    const productId = await newProduct('H')
    const a = addAsset(ctx, { productId, sourcePath: sourceFile('h1.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    const b = addAsset(ctx, { productId, sourcePath: sourceFile('h2.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')

    reorderAssets(ctx, productId, [b.asset_id, a.asset_id], 'dev')
    const order = ctx.db
      .prepare('SELECT asset_id FROM assets WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort_order')
      .all(productId) as Array<{ asset_id: string }>
    expect(order.map((row) => row.asset_id)).toEqual([b.asset_id, a.asset_id])

    expect(() => reorderAssets(ctx, productId, [a.asset_id], 'dev')).toThrowError(/调序入参/)
  })

  it('已删除行占着低序号时调序仍成功', async () => {
    const productId = await newProduct('J')
    const a = addAsset(ctx, { productId, sourcePath: sourceFile('j1.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    const b = addAsset(ctx, { productId, sourcePath: sourceFile('j2.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    const c = addAsset(ctx, { productId, sourcePath: sourceFile('j3.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    removeAsset(ctx, a.asset_id, 'dev')

    reorderAssets(ctx, productId, [c.asset_id, b.asset_id], 'dev')
    const rows = ctx.db
      .prepare('SELECT asset_id, sort_order, deleted_at FROM assets WHERE product_id = ? ORDER BY sort_order')
      .all(productId) as Array<{ asset_id: string; sort_order: number; deleted_at: string | null }>
    const live = rows.filter((row) => row.deleted_at === null).map((row) => ({ id: row.asset_id, order: row.sort_order }))
    expect(live).toEqual([
      { id: c.asset_id, order: 0 },
      { id: b.asset_id, order: 1 },
    ])
    const deleted = rows.find((row) => row.asset_id === a.asset_id)
    expect(deleted?.sort_order).toBeGreaterThanOrEqual(1000000)
  })

  it('已删除图片不能设为缩略图，标记更新写日志', async () => {
    const productId = await newProduct('I')
    const first = addAsset(ctx, { productId, sourcePath: sourceFile('i1.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')
    const second = addAsset(ctx, { productId, sourcePath: sourceFile('i2.png'), isAiGenerated: false, needsAiWatermark: false }, 'dev')

    setThumbnail(ctx, second.asset_id, 'dev')
    removeAsset(ctx, second.asset_id, 'dev')
    expect(() => setThumbnail(ctx, second.asset_id, 'dev')).toThrowError(/已删除/)

    updateAssetFlags(ctx, first.asset_id, { isAiGenerated: true, needsAiWatermark: true }, 'dev')
    const flags = ctx.db
      .prepare('SELECT is_ai_generated, needs_ai_watermark FROM assets WHERE asset_id = ?')
      .get(first.asset_id) as { is_ai_generated: number; needs_ai_watermark: number }
    expect(flags.is_ai_generated).toBe(1)
    expect(flags.needs_ai_watermark).toBe(1)
    const log = ctx.db
      .prepare("SELECT * FROM change_logs WHERE entity_id = ? AND field = 'is_ai_generated'")
      .get(first.asset_id) as Record<string, unknown>
    expect(log.action).toBe('update')
  })
})
