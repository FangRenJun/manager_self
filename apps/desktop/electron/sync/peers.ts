import type { DatabaseSync } from 'node:sqlite'

import type { SyncRunStatus } from '@allegro/core'

import { ServiceError } from '../services/errors'
import { readSetting, writeSetting } from '../services/settingsService'

export interface SyncPeerRecord {
  peer_device_id: string
  peer_name: string
  last_sent_seq: number
  last_received_seq: number
  last_sync_at: string | null
  sync_status: SyncRunStatus
}

export const PEER_NAMES_KEY = 'sync.peer_names'

export interface PeerNameSnapshot {
  name: string
  updated_at: string
}

function mapPeerRow(row: Record<string, unknown>): SyncPeerRecord {
  return {
    peer_device_id: String(row.peer_device_id),
    peer_name: String(row.peer_name ?? ''),
    last_sent_seq: Number(row.last_sent_seq ?? 0),
    last_received_seq: Number(row.last_received_seq ?? 0),
    last_sync_at: (row.last_sync_at as string | null) ?? null,
    sync_status: (row.sync_status as SyncRunStatus) ?? 'idle',
  }
}

export function listPeers(db: DatabaseSync): SyncPeerRecord[] {
  const rows = db
    .prepare('SELECT * FROM sync_state ORDER BY updated_at DESC, peer_device_id')
    .all() as Array<Record<string, unknown>>
  return rows.map(mapPeerRow)
}

export function findPeerByToken(db: DatabaseSync, token: string): SyncPeerRecord | null {
  if (token.length === 0) return null
  const row = db.prepare('SELECT * FROM sync_state WHERE peer_token = ?').get(token) as
    | Record<string, unknown>
    | undefined
  return row ? mapPeerRow(row) : null
}

export function findPeerByDeviceId(db: DatabaseSync, peerDeviceId: string): SyncPeerRecord | null {
  const row = db.prepare('SELECT * FROM sync_state WHERE peer_device_id = ?').get(peerDeviceId) as
    | Record<string, unknown>
    | undefined
  return row ? mapPeerRow(row) : null
}

export function updatePeerState(
  db: DatabaseSync,
  peerDeviceId: string,
  patch: {
    last_sent_seq?: number
    last_received_seq?: number
    sync_status?: SyncRunStatus
    last_sync_at?: string | null
  },
  now = new Date().toISOString(),
): void {
  db.prepare(
    `UPDATE sync_state SET
       last_sent_seq = COALESCE(?, last_sent_seq),
       last_received_seq = COALESCE(?, last_received_seq),
       sync_status = COALESCE(?, sync_status),
       last_sync_at = COALESCE(?, last_sync_at),
       updated_at = ?
     WHERE peer_device_id = ?`,
  ).run(
    patch.last_sent_seq ?? null,
    patch.last_received_seq ?? null,
    patch.sync_status ?? null,
    patch.last_sync_at === undefined ? null : patch.last_sync_at,
    now,
    peerDeviceId,
  )
}

/** 改名历史（peer 移除后仍能回显当时的名称，5B 冲突展示用）。 */
function appendPeerName(db: DatabaseSync, deviceId: string, name: string, now: string): void {
  const history = readSetting<Record<string, PeerNameSnapshot[]>>(db, PEER_NAMES_KEY) ?? {}
  const entries = Array.isArray(history[deviceId]) ? history[deviceId] : []
  const last = entries[entries.length - 1]
  if (last && last.name === name) return
  writeSetting(db, PEER_NAMES_KEY, {
    ...history,
    [deviceId]: [...entries, { name, updated_at: now }],
  })
}

export function upsertPeer(
  db: DatabaseSync,
  input: { deviceId: string; deviceName: string; peerToken: string; now?: string },
): SyncPeerRecord {
  const now = input.now ?? new Date().toISOString()
  db.prepare(
    `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, last_sent_seq, last_received_seq,
       last_sync_at, sync_status, updated_at)
     VALUES (?, ?, ?, 0, 0, NULL, 'idle', ?)
     ON CONFLICT (peer_device_id) DO UPDATE SET
       peer_name = excluded.peer_name,
       peer_token = excluded.peer_token,
       updated_at = excluded.updated_at`,
  ).run(input.deviceId, input.deviceName, input.peerToken, now)
  appendPeerName(db, input.deviceId, input.deviceName, now)
  const row = db.prepare('SELECT * FROM sync_state WHERE peer_device_id = ?').get(input.deviceId) as Record<
    string,
    unknown
  >
  return mapPeerRow(row)
}

/** 移除 peer：`change_log_peer_state` 按外键级联清理，其 token 立即失效。 */
export function removePeer(db: DatabaseSync, peerDeviceId: string): void {
  const result = db.prepare('DELETE FROM sync_state WHERE peer_device_id = ?').run(peerDeviceId)
  if (Number(result.changes) === 0) {
    throw new ServiceError('ENTITY_NOT_FOUND', `未找到已配对设备：${peerDeviceId}`)
  }
}

export function peerNameHistory(db: DatabaseSync, peerDeviceId: string): PeerNameSnapshot[] {
  const history = readSetting<Record<string, PeerNameSnapshot[]>>(db, PEER_NAMES_KEY) ?? {}
  const entries = history[peerDeviceId]
  return Array.isArray(entries) ? entries : []
}

/** 冲突展示用：取 `at` 时刻最近的一次改名快照；peer 已移除也能回显当时名称。 */
export function peerNameAt(db: DatabaseSync, peerDeviceId: string, at: string | null): string {
  const history = peerNameHistory(db, peerDeviceId)
  if (history.length === 0) return findPeerByDeviceId(db, peerDeviceId)?.peer_name ?? peerDeviceId
  const atMs = at ? Date.parse(at) : Number.NaN
  if (!Number.isFinite(atMs)) return history[history.length - 1].name
  let name = history[0].name
  for (const entry of history) {
    const entryMs = Date.parse(entry.updated_at)
    if (Number.isFinite(entryMs) && entryMs <= atMs) name = entry.name
    else break
  }
  return name
}
