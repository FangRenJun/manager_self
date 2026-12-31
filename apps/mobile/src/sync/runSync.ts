import type { SyncRunStatus } from '@allegro/core/web'

import type { MobileDb } from '../db/sqlite'
import { fetchManifest, postChanges } from './client'
import type { FetchLike, MobileSyncPeer } from './client'
import { countUnresolvedConflicts } from './conflicts'
import { applyIncomingChanges } from './incoming'
import { applyManifestAssets, listPushableChanges } from './manifest'
import { readPeer, updatePeerState } from './peerState'

export interface MobileSyncResult {
  pulled: number
  pushed: number
  applied: number
  conflicts: number
  blocked: boolean
  status: SyncRunStatus
  assets: { inserted: number; updated: number; skipped: number }
}

/**
 * 移动端一轮同步：拉桌面 manifest → 本机字段级合并 → 推送本机增量 → 推进水位。
 * 超时 10 秒、失败不自动重试（`client.ts`）；失败时水位保持不变，由调用方提示重试。
 */
export async function runMobileSync(
  db: MobileDb,
  options: {
    localDeviceId: string
    peer: MobileSyncPeer
    now?: string
    fetchImpl?: FetchLike
  },
): Promise<MobileSyncResult> {
  const now = options.now ?? new Date().toISOString()
  const peerRow = await readPeer(db, options.peer.peerDeviceId)
  if (!peerRow) throw new Error(`未配对设备：${options.peer.peerDeviceId}`)

  const manifest = await fetchManifest(options.peer, peerRow.last_received_seq, options.fetchImpl)
  const incoming = await applyIncomingChanges(db, manifest.changes, {
    localDeviceId: options.localDeviceId,
    peerDeviceId: options.peer.peerDeviceId,
    now,
  })
  const assets = await applyManifestAssets(db, manifest.assets ?? [], now)

  const localChanges = await listPushableChanges(db, options.localDeviceId, peerRow.last_sent_seq)
  let responseConflicts = 0
  let peerBlocked = false
  if (localChanges.length > 0) {
    const response = await postChanges(
      options.peer,
      {
        device_id: options.localDeviceId,
        base_last_seq: peerRow.last_sent_seq,
        changes: localChanges,
      },
      options.fetchImpl,
    )
    responseConflicts = Array.isArray(response.conflicts) ? response.conflicts.length : 0
    peerBlocked = response.sync_status === 'blocked_by_conflict'
  }

  const blocked = incoming.blocked || peerBlocked || (await countUnresolvedConflicts(db)) > 0
  const status: SyncRunStatus = blocked ? 'blocked_by_conflict' : 'success'
  const lastSent =
    localChanges.length > 0 ? localChanges[localChanges.length - 1].seq : peerRow.last_sent_seq

  await updatePeerState(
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
