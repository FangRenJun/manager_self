import type { DatabaseSync } from 'node:sqlite'

import { CHANGE_SOURCES } from '@allegro/core'
import type { ChangeAction, ChangeEntityType, ChangeSource, SyncRunStatus } from '@allegro/core'

import { ServiceError } from '../services/errors'
import { countUnresolvedConflicts } from './conflictStore'
import { getIdentity } from './identity'
import { listPeers } from './peers'

export const SYNC_LOG_DEFAULT_LIMIT = 200
export const SYNC_LOG_MAX_LIMIT = 1000

/** 对端水位 + 待推送条数（change_logs 中 seq 超过 last_sent_seq 的行数）。 */
export interface SyncLogPeer {
  peer_device_id: string
  peer_name: string
  sync_status: SyncRunStatus
  last_sync_at: string | null
  last_sent_seq: number
  last_received_seq: number
  pending_count: number
}

export interface SyncLogEntry {
  seq: number
  change_id: string
  device_id: string
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  action: ChangeAction
  old_value: unknown
  new_value: unknown
  source: ChangeSource
  changed_at: string
  is_local: boolean
}

export interface SyncLogView {
  local_device_id: string
  peers: SyncLogPeer[]
  entries: SyncLogEntry[]
  unresolved_conflict_count: number
}

function parseStored(value: unknown): unknown {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value) as unknown
  } catch {
    return value
  }
}

/** 同步日志页数据源：对端水位（sync_state）+ 变更流水（change_logs，可按来源过滤）。 */
export function buildSyncLog(
  db: DatabaseSync,
  opts: { limit?: number; source?: string } = {},
): SyncLogView {
  const limit = Math.min(Math.max(Number(opts.limit ?? SYNC_LOG_DEFAULT_LIMIT) || SYNC_LOG_DEFAULT_LIMIT, 1), SYNC_LOG_MAX_LIMIT)
  if (opts.source !== undefined && opts.source !== '') {
    if (!(CHANGE_SOURCES as readonly string[]).includes(opts.source)) {
      throw new ServiceError('INPUT_INVALID', `未知变更来源：${opts.source}`)
    }
  }
  const localDeviceId = getIdentity(db).device_id
  const peers: SyncLogPeer[] = listPeers(db).map((peer) => {
    const row = db
      .prepare('SELECT COUNT(*) AS pending FROM change_logs WHERE seq > ?')
      .get(peer.last_sent_seq) as { pending: number }
    return { ...peer, pending_count: Number(row.pending) }
  })

  const where = opts.source ? 'WHERE source = ?' : ''
  const rows = db
    .prepare(`SELECT * FROM change_logs ${where} ORDER BY seq DESC LIMIT ?`)
    .all(...(opts.source ? [opts.source] : []), limit) as Array<Record<string, unknown>>

  const entries: SyncLogEntry[] = rows.map((row) => ({
    seq: Number(row.seq),
    change_id: String(row.change_id),
    device_id: String(row.device_id),
    entity_type: row.entity_type as ChangeEntityType,
    entity_id: String(row.entity_id),
    field: String(row.field),
    action: row.action as ChangeAction,
    old_value: parseStored(row.old_value),
    new_value: parseStored(row.new_value),
    source: row.source as ChangeSource,
    changed_at: String(row.changed_at),
    is_local: String(row.device_id) === localDeviceId,
  }))

  return {
    local_device_id: localDeviceId,
    peers,
    entries,
    unresolved_conflict_count: countUnresolvedConflicts(db),
  }
}
