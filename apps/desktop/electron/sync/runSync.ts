import type { DatabaseSync } from 'node:sqlite'

import type { SyncRunStatus } from '@allegro/core'

import { ServiceError } from '../services/errors'
import { fetchManifest, postChanges } from './client'
import type { SyncPeerEndpoint } from './client'
import { readAssetMode, transferAssets } from './assetTransferService'
import type { AssetTransferResult, SyncAssetMode } from './assetTransferService'
import { countUnresolvedConflicts } from './conflictStore'
import { applyIncomingChanges } from './incomingService'
import { listPushableChanges } from './manifestService'
import { findPeerByDeviceId, updatePeerState } from './peers'

export interface SyncRunResult {
  pulled: number
  pushed: number
  applied: number
  conflicts: number
  blocked: boolean
  status: SyncRunStatus
  assets?: AssetTransferResult
}

export function markChangesSyncedForPeer(
  db: DatabaseSync,
  peerDeviceId: string,
  changeIds: string[],
  now = new Date().toISOString(),
): void {
  const statement = db.prepare(
    `INSERT INTO change_log_peer_state (change_id, peer_device_id, synced, updated_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT (change_id, peer_device_id) DO UPDATE SET synced = 1, updated_at = excluded.updated_at`,
  )
  for (const changeId of changeIds) statement.run(changeId, peerDeviceId, now)
}

/**
 * 一轮同步：拉对端 manifest → 本地合并 → 推送本机增量 → 更新水位与 peer 状态。
 * 超时与失败由 `client.ts` 处理（10 秒、不重试）；失败时抛出，水位保持不变。
 */
export async function runSync(
  db: DatabaseSync,
  options: {
    localDeviceId: string
    peer: SyncPeerEndpoint
    now?: string
    /** 提供 `userDataDir` 才会执行图片传输；按 `asset_mode` 决定范围。 */
    userDataDir?: string
    assetMode?: SyncAssetMode
    requestedAssetIds?: string[]
  },
): Promise<SyncRunResult> {
  const now = options.now ?? new Date().toISOString()
  const peerRow = findPeerByDeviceId(db, options.peer.peerDeviceId)
  if (!peerRow) throw new ServiceError('ENTITY_NOT_FOUND', `未配对设备：${options.peer.peerDeviceId}`)

  const manifest = await fetchManifest(options.peer, peerRow.last_received_seq)
  const incoming = applyIncomingChanges(db, manifest.changes, {
    localDeviceId: options.localDeviceId,
    peerDeviceId: options.peer.peerDeviceId,
    now,
  })

  const localChanges = listPushableChanges(db, options.localDeviceId, peerRow.last_sent_seq)
  let responseConflicts = 0
  let peerBlocked = false
  if (localChanges.length > 0) {
    const response = await postChanges(options.peer, {
      device_id: options.localDeviceId,
      base_last_seq: peerRow.last_sent_seq,
      changes: localChanges,
    })
    responseConflicts = Array.isArray(response.conflicts) ? response.conflicts.length : 0
    peerBlocked = response.sync_status === 'blocked_by_conflict'
    markChangesSyncedForPeer(
      db,
      options.peer.peerDeviceId,
      localChanges.map((change) => change.change_id),
      now,
    )
  }

  const blocked = incoming.blocked || peerBlocked || countUnresolvedConflicts(db) > 0
  const status: SyncRunStatus = blocked ? 'blocked_by_conflict' : 'success'
  const lastSent = localChanges.length > 0 ? localChanges[localChanges.length - 1].seq : peerRow.last_sent_seq

  updatePeerState(
    db,
    options.peer.peerDeviceId,
    {
      last_sent_seq: lastSent,
      last_received_seq: Math.max(peerRow.last_received_seq, manifest.latest_seq),
      last_sync_at: now,
      sync_status: status,
    },
    now,
  )

  const assets = options.userDataDir
    ? await transferAssets(db, {
        userDataDir: options.userDataDir,
        peer: options.peer,
        assets: manifest.assets,
        mode: options.assetMode ?? readAssetMode(db),
        requestedAssetIds: options.requestedAssetIds,
        now,
      })
    : undefined

  return {
    pulled: manifest.changes.length,
    pushed: localChanges.length,
    applied: incoming.applied.length,
    conflicts: incoming.conflicts.length + responseConflicts,
    blocked,
    status,
    assets,
  }
}
