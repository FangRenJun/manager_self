import {
  ASSET_ALLOWED_EXTENSIONS,
  MAX_ASSET_BYTES,
  MAX_ASSETS_PER_PRODUCT,
} from '@allegro/core/web'
import type { Asset } from '@allegro/core/web'

import { ulid } from '../db/ids'
import { mapAssetRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'
import { bytesToBase64 } from '../sync/packFilePort'
import { webSha256 } from '../sync/sha256'
import { logFieldChange } from './changeLog'
import { MobileInputError } from './products'

/**
 * 图片文件 I/O 端口：与 `PackFilePort` 同一套路——生产实现惰性 `import()` Capacitor Filesystem
 * （Documents 目录，随应用持久保存），测试注入内存实现，node 单元测试不必拉起 Capacitor。
 */
export interface AssetFilePort {
  writeBytes(relPath: string, bytes: Uint8Array): Promise<void>
  deleteBytes(relPath: string): Promise<void>
}

/** `assets/<product_id>/<asset_id>.<ext>`，与桌面 `assets.file_path` 口径一致（相对路径、正斜杠）。 */
export function assetRelPath(productId: string, assetId: string, ext: string): string {
  return `assets/${productId}/${assetId}.${ext}`
}

function newAssetId(): string {
  return `ast_${ulid().toLowerCase()}`
}

export function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot === -1 ? '' : fileName.slice(dot + 1).toLowerCase()
}

async function countLive(db: MobileDb, productId: string): Promise<number> {
  const rows = await db.query(
    'SELECT COUNT(*) AS count FROM assets WHERE product_id = ? AND deleted_at IS NULL',
    [productId],
  )
  return Number(rows[0]?.count ?? 0)
}

async function nextSortOrder(db: MobileDb, productId: string): Promise<number> {
  const rows = await db.query(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM assets WHERE product_id = ?',
    [productId],
  )
  return Number(rows[0]?.next ?? 0)
}

export async function listLiveAssets(db: MobileDb, productId: string): Promise<Asset[]> {
  const rows = await db.query(
    'SELECT * FROM assets WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort_order',
    [productId],
  )
  return rows.map(mapAssetRow)
}

/**
 * 新增图片：先按桌面口径校验（商品存在、上限 16 张、扩展名 png/jpg/jpeg/webp、≤20MB），
 * 再把字节写入文件端口并用 `webSha256` 计算校验和，最后在同一事务内落 `assets` 行 +
 * `change_logs`（`entity_type='asset'`、`source='mobile'`）。首张自动成为缩略图。
 */
export async function addAsset(
  db: MobileDb,
  port: AssetFilePort,
  input: { productId: string; deviceId: string; fileName: string; bytes: Uint8Array; now?: string },
): Promise<Asset> {
  const hits = await db.query(
    'SELECT 1 AS hit FROM products WHERE product_id = ? AND deleted_at IS NULL',
    [input.productId],
  )
  if (hits.length === 0) throw new MobileInputError(`商品不存在或已删除：${input.productId}`)
  if ((await countLive(db, input.productId)) >= MAX_ASSETS_PER_PRODUCT) {
    throw new MobileInputError(`每个商品最多 ${MAX_ASSETS_PER_PRODUCT} 张图片`)
  }

  const ext = extensionOf(input.fileName)
  if (!(ASSET_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new MobileInputError(`不支持的图片类型：.${ext || '?'}（仅 png/jpg/jpeg/webp）`)
  }
  if (input.bytes.byteLength > MAX_ASSET_BYTES) {
    throw new MobileInputError(`图片超过 ${MAX_ASSET_BYTES / 1024 / 1024}MB 上限`)
  }

  const assetId = newAssetId()
  const relPath = assetRelPath(input.productId, assetId, ext)
  const checksum = webSha256(input.bytes)
  const now = input.now ?? new Date().toISOString()

  // 与桌面同序：先落文件，再写库行；库写失败时文件成为可被后续对账清理的孤儿。
  await port.writeBytes(relPath, input.bytes)

  const sortOrder = await nextSortOrder(db, input.productId)
  const isThumbnail = (await countLive(db, input.productId)) === 0
  await db.transaction(async () => {
    await db.run(
      `INSERT INTO assets
        (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
         is_ai_generated, needs_ai_watermark, created_at, deleted_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 0, 0, ?, NULL)`,
      [
        assetId,
        input.productId,
        relPath,
        checksum,
        input.bytes.byteLength,
        sortOrder,
        isThumbnail ? 1 : 0,
        now,
      ],
    )
    await logFieldChange(db, {
      entity_type: 'asset',
      entity_id: assetId,
      field: 'file_path',
      action: 'create',
      old_value: null,
      new_value: relPath,
      device_id: input.deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })

  const rows = await db.query('SELECT * FROM assets WHERE asset_id = ?', [assetId])
  return mapAssetRow(rows[0])
}

/**
 * 删除图片：确认后写墓碑行（保留供同步对账）并把 `is_thumbnail` 顺延给下一张，
 * 最后尽力删除 Documents 内的文件（失败不阻断，与桌面物理删语义一致）。
 */
export async function removeAsset(
  db: MobileDb,
  port: AssetFilePort,
  input: { assetId: string; deviceId: string; now?: string },
): Promise<void> {
  const rows = await db.query('SELECT * FROM assets WHERE asset_id = ?', [input.assetId])
  const row = rows[0]
  if (!row) throw new MobileInputError(`图片不存在：${input.assetId}`)
  if (row.deleted_at !== null && row.deleted_at !== undefined) return

  const now = input.now ?? new Date().toISOString()
  const productId = String(row.product_id)
  await db.transaction(async () => {
    await db.run('UPDATE assets SET deleted_at = ? WHERE asset_id = ?', [now, input.assetId])
    if (Number(row.is_thumbnail) === 1) {
      const nextThumb = await db.query(
        `SELECT asset_id FROM assets
         WHERE product_id = ? AND deleted_at IS NULL AND asset_id <> ?
         ORDER BY sort_order ASC LIMIT 1`,
        [productId, input.assetId],
      )
      const nextId = nextThumb[0] ? String(nextThumb[0].asset_id) : null
      if (nextId) await db.run('UPDATE assets SET is_thumbnail = 1 WHERE asset_id = ?', [nextId])
    }
    await logFieldChange(db, {
      entity_type: 'asset',
      entity_id: input.assetId,
      field: 'deleted_at',
      action: 'delete',
      old_value: null,
      new_value: now,
      device_id: input.deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })

  const filePath = typeof row.file_path === 'string' && row.file_path.length > 0 ? row.file_path : null
  if (filePath) {
    try {
      await port.deleteBytes(filePath)
    } catch {
      /* 文件已被外部删除或权限受限，忽略 */
    }
  }
}

/** 生产实现：图片文件保存在应用 Documents 目录下（卸载随应用数据清理）。 */
export const pluginAssetFilePort: AssetFilePort = {
  async writeBytes(relPath, bytes) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    const dir = relPath.slice(0, relPath.lastIndexOf('/'))
    await Filesystem.mkdir({ path: dir, directory: Directory.Documents, recursive: true })
    await Filesystem.writeFile({
      path: relPath,
      data: bytesToBase64(bytes),
      directory: Directory.Documents,
    })
  },

  async deleteBytes(relPath) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem')
    try {
      await Filesystem.deleteFile({ path: relPath, directory: Directory.Documents })
    } catch {
      /* 尽力而为：文件缺失不报错 */
    }
  },
}
