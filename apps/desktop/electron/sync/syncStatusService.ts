import type { DatabaseSync } from 'node:sqlite'

import type { SyncRunStatus } from '@allegro/core'

import { ServiceError } from '../services/errors'
import { countUnresolvedConflicts } from './conflictStore'
import { updatePeerState } from './peers'

/** 标记同步完成：存在未解决冲突时抛 `SYNC_BLOCKED_BY_CONFLICT`。 */
export function markPeerSuccess(db: DatabaseSync, peerDeviceId: string, now = new Date().toISOString()): void {
  if (countUnresolvedConflicts(db) > 0) {
    throw new ServiceError('SYNC_BLOCKED_BY_CONFLICT', '存在未解决冲突，同步不得标记完成')
  }
  updatePeerState(db, peerDeviceId, { sync_status: 'success', last_sync_at: now }, now)
}

export function markPeerBlocked(db: DatabaseSync, peerDeviceId: string, now = new Date().toISOString()): void {
  updatePeerState(db, peerDeviceId, { sync_status: 'blocked_by_conflict', last_sync_at: now }, now)
}

export function peerStatus(db: DatabaseSync, peerDeviceId: string): SyncRunStatus {
  const row = db.prepare('SELECT sync_status FROM sync_state WHERE peer_device_id = ?').get(peerDeviceId) as
    | { sync_status: SyncRunStatus }
    | undefined
  return row?.sync_status ?? 'idle'
}
