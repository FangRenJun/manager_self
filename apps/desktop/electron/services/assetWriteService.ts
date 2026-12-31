import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import {
  ASSET_ALLOWED_EXTENSIONS,
  MAX_ASSET_BYTES,
  MAX_ASSETS_PER_PRODUCT,
} from '@allegro/core'
import type { Asset } from '@allegro/core'

import { ServiceError } from './errors'
import { logFieldChange } from './logService'
import { mapAssetRow } from './types'

export interface AssetContext {
  db: DatabaseSync
  userDataDir: string
  assetsDir: string
}

function newAssetId(): string {
  return `ast_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function readAssetRow(db: DatabaseSync, assetId: string): Record<string, unknown> {
  const row = db.prepare('SELECT * FROM assets WHERE asset_id = ?').get(assetId) as
    | Record<string, unknown>
    | undefined
  if (!row) throw new ServiceError('REQUIRED_MISSING', `资产不存在：${assetId}`)
  return row
}

function countLiveAssets(db: DatabaseSync, productId: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM assets WHERE product_id = ? AND deleted_at IS NULL')
    .get(productId) as { count: number }
  return Number(row.count)
}

function nextSortOrder(db: DatabaseSync, productId: string): number {
  const row = db
    .prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM assets WHERE product_id = ?')
    .get(productId) as { next: number }
  return Number(row.next)
}

export function addAsset(
  ctx: AssetContext,
  input: {
    productId: string
    sourcePath?: string | null
    url?: string | null
    isAiGenerated: boolean
    needsAiWatermark: boolean
  },
  deviceId: string,
): Asset {
  const { db } = ctx
  const product = db.prepare('SELECT 1 AS hit FROM products WHERE product_id = ? AND deleted_at IS NULL').get(input.productId)
  if (!product) throw new ServiceError('REQUIRED_MISSING', `商品不存在或已删除：${input.productId}`)
  if (countLiveAssets(db, input.productId) >= MAX_ASSETS_PER_PRODUCT) {
    throw new ServiceError('ASSET_LIMIT_EXCEEDED', `每个商品最多 ${MAX_ASSETS_PER_PRODUCT} 张图片`)
  }

  const assetId = newAssetId()
  const now = new Date().toISOString()
  let relativePath: string | null = null
  let checksum: string | null = null
  let size: number | null = null

  if (input.sourcePath) {
    if (!existsSync(input.sourcePath)) throw new ServiceError('ASSET_SOURCE_MISSING', `文件不存在：${input.sourcePath}`)
    const ext = extname(input.sourcePath).replace(/^\./, '').toLowerCase()
    if (!(ASSET_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
      throw new ServiceError('ASSET_UNSUPPORTED_TYPE', `不支持的图片类型：.${ext}（仅 png/jpg/jpeg/webp）`)
    }
    const bytes = statSync(input.sourcePath)
    if (bytes.size > MAX_ASSET_BYTES) {
      throw new ServiceError('ASSET_TOO_LARGE', `图片超过 ${MAX_ASSET_BYTES / 1024 / 1024}MB 上限`)
    }
    const targetDir = resolve(ctx.assetsDir, input.productId)
    if (!targetDir.startsWith(ctx.assetsDir + sep)) throw new ServiceError('INPUT_INVALID', '非法资产目录')
    mkdirSync(targetDir, { recursive: true })
    const targetPath = join(targetDir, `${assetId}.${ext}`)
    copyFileSync(input.sourcePath, targetPath)
    checksum = createHash('sha256').update(readFileSync(targetPath)).digest('hex')
    size = bytes.size
    relativePath = join('assets', input.productId, `${assetId}.${ext}`).split(sep).join('/')
  } else if (!input.url) {
    throw new ServiceError('ASSET_SOURCE_MISSING', '必须提供本地文件或外部 URL')
  }

  const sortOrder = nextSortOrder(db, input.productId)
  const isThumbnail = countLiveAssets(db, input.productId) === 0

  db.exec('BEGIN')
  try {
    db.prepare(
      `INSERT INTO assets
        (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
         is_ai_generated, needs_ai_watermark, created_at, deleted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(
      assetId,
      input.productId,
      relativePath,
      input.url ?? null,
      checksum,
      size,
      sortOrder,
      isThumbnail ? 1 : 0,
      input.isAiGenerated ? 1 : 0,
      input.needsAiWatermark ? 1 : 0,
      now,
    )
    logFieldChange(db, {
      entity_type: 'asset',
      entity_id: assetId,
      field: 'file_path',
      action: 'create',
      old_value: null,
      new_value: relativePath ?? input.url,
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  return mapAssetRow(readAssetRow(db, assetId))
}

export function removeAsset(ctx: AssetContext, assetId: string, deviceId: string): void {
  const { db } = ctx
  const row = readAssetRow(db, assetId)
  if (row.deleted_at !== null) return
  const now = new Date().toISOString()
  const productId = String(row.product_id)
  const filePath = typeof row.file_path === 'string' && row.file_path.length > 0 ? row.file_path : null

  db.exec('BEGIN')
  try {
    db.prepare('UPDATE assets SET deleted_at = ? WHERE asset_id = ?').run(now, assetId)
    if (Number(row.is_thumbnail) === 1) {
      const nextThumb = db
        .prepare(
          `SELECT asset_id FROM assets
           WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC LIMIT 1`,
        )
        .get(productId) as { asset_id: string } | undefined
      if (nextThumb) db.prepare('UPDATE assets SET is_thumbnail = 1 WHERE asset_id = ?').run(nextThumb.asset_id)
    }
    logFieldChange(db, {
      entity_type: 'asset',
      entity_id: assetId,
      field: 'deleted_at',
      action: 'delete',
      old_value: null,
      new_value: now,
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  // 库内保留墓碑行供同步链路对账；确认后磁盘上的本地图直接删除（尽力而为，不因文件缺失报错）。
  if (filePath) {
    try {
      rmSync(join(ctx.userDataDir, filePath), { force: true })
    } catch {
      /* 文件已被外部删除或权限受限，忽略 */
    }
  }
}

export function reorderAssets(
  ctx: AssetContext,
  productId: string,
  orderedAssetIds: string[],
  deviceId: string,
): void {
  const { db } = ctx
  const current = db
    .prepare('SELECT asset_id FROM assets WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC')
    .all(productId) as Array<{ asset_id: string }>
  const currentIds = current.map((row) => row.asset_id)
  const sameSet =
    currentIds.length === orderedAssetIds.length && new Set(orderedAssetIds).size === orderedAssetIds.length &&
    orderedAssetIds.every((id) => currentIds.includes(id))
  if (!sameSet) throw new ServiceError('ASSET_ORDER_DUPLICATE', '调序入参必须覆盖该商品全部未删除图片且不重复')

  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    const update = db.prepare('UPDATE assets SET sort_order = ? WHERE asset_id = ?')
    // DDL 的 CHECK (sort_order >= 0) 不允许负数中转；所有行（含已删除）先用大偏移挪开，再写回 0..n-1。
    db.prepare('UPDATE assets SET sort_order = sort_order + 1000000 WHERE product_id = ?').run(productId)
    orderedAssetIds.forEach((id, index) => update.run(index, id))
    logFieldChange(db, {
      entity_type: 'asset',
      entity_id: productId,
      field: 'sort_order',
      action: 'update',
      old_value: currentIds,
      new_value: orderedAssetIds,
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function setThumbnail(ctx: AssetContext, assetId: string, deviceId: string): void {
  const { db } = ctx
  const row = readAssetRow(db, assetId)
  if (row.deleted_at !== null) throw new ServiceError('ENTITY_DELETED', '已删除图片不能设为缩略图')
  const productId = String(row.product_id)
  const now = new Date().toISOString()

  db.exec('BEGIN')
  try {
    db.prepare('UPDATE assets SET is_thumbnail = 0 WHERE product_id = ? AND deleted_at IS NULL').run(productId)
    db.prepare('UPDATE assets SET is_thumbnail = 1 WHERE asset_id = ?').run(assetId)
    logFieldChange(db, {
      entity_type: 'asset',
      entity_id: assetId,
      field: 'is_thumbnail',
      action: 'update',
      old_value: false,
      new_value: true,
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function updateAssetFlags(
  ctx: AssetContext,
  assetId: string,
  flags: { isAiGenerated: boolean; needsAiWatermark: boolean },
  deviceId: string,
): void {
  const { db } = ctx
  const row = readAssetRow(db, assetId)
  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE assets SET is_ai_generated = ?, needs_ai_watermark = ? WHERE asset_id = ?').run(
      flags.isAiGenerated ? 1 : 0,
      flags.needsAiWatermark ? 1 : 0,
      assetId,
    )
    if (Number(row.is_ai_generated) !== (flags.isAiGenerated ? 1 : 0)) {
      logFieldChange(db, {
        entity_type: 'asset',
        entity_id: assetId,
        field: 'is_ai_generated',
        action: 'update',
        old_value: Number(row.is_ai_generated) === 1,
        new_value: flags.isAiGenerated,
        device_id: deviceId,
        source: 'desktop',
        changed_at: now,
      })
    }
    if (Number(row.needs_ai_watermark) !== (flags.needsAiWatermark ? 1 : 0)) {
      logFieldChange(db, {
        entity_type: 'asset',
        entity_id: assetId,
        field: 'needs_ai_watermark',
        action: 'update',
        old_value: Number(row.needs_ai_watermark) === 1,
        new_value: flags.needsAiWatermark,
        device_id: deviceId,
        source: 'desktop',
        changed_at: now,
      })
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
