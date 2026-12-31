import { filterPushableLogs } from '@allegro/core/web'
import type { ChangeLog } from '@allegro/core/web'

import { mapChangeLogRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'
import type { SyncManifestAsset } from './client'

/** 本机可推送变更：`seq > since_seq` 且 `device_id = 本机`，并排除 `source='remote'` 回声。 */
export async function listPushableChanges(
  db: MobileDb,
  localDeviceId: string,
  sinceSeq: number,
): Promise<ChangeLog[]> {
  const rows = await db.query(
    'SELECT * FROM change_logs WHERE seq > ? AND device_id = ? ORDER BY seq',
    [sinceSeq, localDeviceId],
  )
  return filterPushableLogs(rows.map(mapChangeLogRow))
}

export async function latestLocalSeq(db: MobileDb): Promise<number> {
  const rows = await db.query('SELECT COALESCE(MAX(seq), 0) AS seq FROM change_logs')
  return Number(rows[0]?.seq ?? 0)
}

/**
 * 桌面 manifest 的资产元数据 → 本机 `assets`（移动端不传二进制）：
 * 本地商品存在且资产缺失时补建行；已存在只刷新 `url`/`checksum`/`size`/`deleted_at`，
 * 不动 `sort_order`/缩略图标记，避免撞 `UNIQUE (product_id, sort_order)` 与单缩略图部分索引。
 */
export async function applyManifestAssets(
  db: MobileDb,
  assets: SyncManifestAsset[],
  now: string,
): Promise<{ inserted: number; updated: number; skipped: number }> {
  let inserted = 0
  let updated = 0
  let skipped = 0

  for (const asset of assets) {
    const productRows = await db.query('SELECT 1 AS hit FROM products WHERE product_id = ?', [asset.product_id])
    if (!productRows[0]) {
      skipped += 1
      continue
    }

    const existing = await db.query('SELECT asset_id FROM assets WHERE asset_id = ?', [asset.asset_id])
    if (!existing[0]) {
      try {
        await db.run(
          `INSERT INTO assets
            (asset_id, product_id, url, checksum, size, sort_order, is_thumbnail, is_ai_generated,
             needs_ai_watermark, deleted_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            asset.asset_id,
            asset.product_id,
            asset.url,
            asset.checksum,
            asset.size,
            asset.sort_order,
            asset.is_thumbnail ? 1 : 0,
            asset.is_ai_generated ? 1 : 0,
            asset.needs_ai_watermark ? 1 : 0,
            asset.deleted_at,
            now,
          ],
        )
        inserted += 1
      } catch {
        skipped += 1
      }
      continue
    }

    await db.run('UPDATE assets SET url = ?, checksum = ?, size = ?, deleted_at = ? WHERE asset_id = ?', [
      asset.url,
      asset.checksum,
      asset.size,
      asset.deleted_at,
      asset.asset_id,
    ])
    updated += 1
  }

  return { inserted, updated, skipped }
}
