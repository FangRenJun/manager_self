import type { SyncRunStatus } from '@allegro/core/web'

import { readSetting, writeSetting } from '../db/settings'
import type { MobileDb } from '../db/sqlite'

export interface PeerEndpointRecord {
  ip: string
  port: number
}

/** 与桌面同名同结构：`app_settings['sync.peer_endpoints'] = { [peer_device_id]: { ip, port } }`。 */
export const PEER_ENDPOINTS_KEY = 'sync.peer_endpoints'

export interface MobilePeer {
  peer_device_id: string
  peer_name: string
  peer_token: string
  last_sent_seq: number
  last_received_seq: number
  last_sync_at: string | null
  sync_status: SyncRunStatus
}

export interface ResolvedPeer {
  baseUrl: string
  peerToken: string
  peerDeviceId: string
}

export async function readPeerEndpoints(db: MobileDb): Promise<Record<string, PeerEndpointRecord>> {
  const stored = await readSetting<Record<string, PeerEndpointRecord>>(db, PEER_ENDPOINTS_KEY)
  if (!stored || typeof stored !== 'object') return {}
  const result: Record<string, PeerEndpointRecord> = {}
  for (const [deviceId, entry] of Object.entries(stored)) {
    if (entry && typeof entry.ip === 'string' && Number.isInteger(entry.port) && entry.port > 0) {
      result[deviceId] = { ip: entry.ip, port: Number(entry.port) }
    }
  }
  return result
}

/** 配对成功后把桌面地址落到本机；移动端「立即同步」据此主动连桌面。 */
export async function writePeerEndpoint(
  db: MobileDb,
  peerDeviceId: string,
  endpoint: PeerEndpointRecord,
  now = new Date().toISOString(),
): Promise<void> {
  await writeSetting(db, PEER_ENDPOINTS_KEY, { ...(await readPeerEndpoints(db)), [peerDeviceId]: endpoint }, now)
}

export async function deletePeerEndpoint(db: MobileDb, peerDeviceId: string): Promise<void> {
  const next = await readPeerEndpoints(db)
  delete next[peerDeviceId]
  await writeSetting(db, PEER_ENDPOINTS_KEY, next)
}

function mapPeerRow(row: Record<string, unknown>): MobilePeer {
  return {
    peer_device_id: String(row.peer_device_id),
    peer_name: String(row.peer_name ?? ''),
    peer_token: String(row.peer_token ?? ''),
    last_sent_seq: Number(row.last_sent_seq ?? 0),
    last_received_seq: Number(row.last_received_seq ?? 0),
    last_sync_at: (row.last_sync_at as string | null) ?? null,
    sync_status: (row.sync_status as SyncRunStatus) ?? 'idle',
  }
}

export async function listPeers(db: MobileDb): Promise<MobilePeer[]> {
  const rows = await db.query('SELECT * FROM sync_state ORDER BY peer_name')
  return rows.map(mapPeerRow)
}

export async function readPeer(db: MobileDb, peerDeviceId: string): Promise<MobilePeer | null> {
  const rows = await db.query('SELECT * FROM sync_state WHERE peer_device_id = ?', [peerDeviceId])
  return rows[0] ? mapPeerRow(rows[0]) : null
}

/** `/pair` 成功后 upsert peer 行：token 覆盖、水位保留、状态回 `idle`。 */
export async function upsertPairedPeer(
  db: MobileDb,
  input: { deviceId: string; deviceName: string; peerToken: string; now?: string },
): Promise<MobilePeer> {
  const now = input.now ?? new Date().toISOString()
  await db.run(
    `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (peer_device_id) DO UPDATE SET
       peer_name = excluded.peer_name,
       peer_token = excluded.peer_token,
       sync_status = 'idle',
       updated_at = excluded.updated_at`,
    [input.deviceId, input.deviceName, input.peerToken, now],
  )
  const peer = await readPeer(db, input.deviceId)
  if (!peer) throw new Error(`peer 写入失败：${input.deviceId}`)
  return peer
}

export async function updatePeerState(
  db: MobileDb,
  peerDeviceId: string,
  patch: Partial<Pick<MobilePeer, 'last_sent_seq' | 'last_received_seq' | 'last_sync_at' | 'sync_status' | 'peer_name'>>,
  now = new Date().toISOString(),
): Promise<void> {
  const current = await readPeer(db, peerDeviceId)
  if (!current) return
  const next = { ...current, ...patch }
  await db.run(
    `UPDATE sync_state SET peer_name = ?, last_sent_seq = ?, last_received_seq = ?, last_sync_at = ?,
       sync_status = ?, updated_at = ? WHERE peer_device_id = ?`,
    [
      next.peer_name,
      next.last_sent_seq,
      next.last_received_seq,
      next.last_sync_at,
      next.sync_status,
      now,
      peerDeviceId,
    ],
  )
}

/** 解析出可直接请求的桌面地址（无地址或无 token 返回 null）。 */
export async function resolvePeer(db: MobileDb, peerDeviceId: string): Promise<ResolvedPeer | null> {
  const endpoint = (await readPeerEndpoints(db))[peerDeviceId]
  if (!endpoint) return null
  const peer = await readPeer(db, peerDeviceId)
  if (!peer || peer.peer_token.length === 0) return null
  return {
    baseUrl: `http://${endpoint.ip}:${endpoint.port}`,
    peerToken: peer.peer_token,
    peerDeviceId,
  }
}
