import type { DatabaseSync } from 'node:sqlite'

import type { ConflictLog } from '@allegro/core'

import { listConflicts } from './conflictStore'
import { peerNameAt } from './peers'

export interface SyncConflictView extends ConflictLog {
  /** 冲突发生时的对端设备名快照（取 `sync.peer_names`）。 */
  peer_name: string
}

export function listConflictViews(db: DatabaseSync, status?: ConflictLog['status']): SyncConflictView[] {
  return listConflicts(db, status).map((conflict) => ({
    ...conflict,
    peer_name: peerNameAt(db, conflict.remote_device_id, conflict.created_at),
  }))
}
