import type { DatabaseSync } from 'node:sqlite'

import { filterPushableLogs } from '@allegro/core'
import type { ChangeLog } from '@allegro/core'

import { mapChangeLogRow } from '../services/types'
import { countUnresolvedConflicts } from './conflictStore'

export interface SyncManifestAsset {
  asset_id: string
  product_id: string
  url: string | null
  checksum: string | null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
  deleted_at: string | null
}

export interface SyncManifest {
  device_id: string
  latest_seq: number
  unresolved_conflict_count: number
  changes: ChangeLog[]
  assets: SyncManifestAsset[]
}

export function mapAssetRowToManifest(row: Record<string, unknown>): SyncManifestAsset {
  return {
    asset_id: String(row.asset_id),
    product_id: String(row.product_id),
    url: (row.url as string | null) ?? null,
    checksum: (row.checksum as string | null) ?? null,
    size: row.size === null || row.size === undefined ? null : Number(row.size),
    sort_order: Number(row.sort_order),
    is_thumbnail: Number(row.is_thumbnail) === 1,
    is_ai_generated: Number(row.is_ai_generated) === 1,
    needs_ai_watermark: Number(row.needs_ai_watermark) === 1,
    deleted_at: (row.deleted_at as string | null) ?? null,
  }
}

export function latestLocalSeq(db: DatabaseSync): number {
  const row = db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM change_logs').get() as { seq: number }
  return Number(row.seq)
}

/** 本机可推送变更：`seq > since_seq` 且 `device_id = 本机`，并排除 `source='remote'` 回声。 */
export function listPushableChanges(db: DatabaseSync, localDeviceId: string, sinceSeq: number): ChangeLog[] {
  const rows = db
    .prepare(
      `SELECT * FROM change_logs
       WHERE seq > ? AND device_id = ?
       ORDER BY seq`,
    )
    .all(sinceSeq, localDeviceId) as Array<Record<string, unknown>>
  return filterPushableLogs(rows.map(mapChangeLogRow))
}

export function buildManifest(
  db: DatabaseSync,
  input: { localDeviceId: string; sinceSeq: number },
): SyncManifest {
  const assets = db
    .prepare('SELECT * FROM assets ORDER BY product_id, sort_order')
    .all() as Array<Record<string, unknown>>

  return {
    device_id: input.localDeviceId,
    latest_seq: latestLocalSeq(db),
    unresolved_conflict_count: countUnresolvedConflicts(db),
    changes: listPushableChanges(db, input.localDeviceId, input.sinceSeq),
    assets: assets.map(mapAssetRowToManifest),
  }
}
