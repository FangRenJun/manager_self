import type { DatabaseSync } from 'node:sqlite'

import { readSetting, writeSetting } from '../services/settingsService'

export interface PeerEndpointRecord {
  ip: string
  port: number
}

export const PEER_ENDPOINTS_KEY = 'sync.peer_endpoints'

export function readPeerEndpoints(db: DatabaseSync): Record<string, PeerEndpointRecord> {
  const stored = readSetting<Record<string, PeerEndpointRecord>>(db, PEER_ENDPOINTS_KEY)
  if (!stored || typeof stored !== 'object') return {}
  const result: Record<string, PeerEndpointRecord> = {}
  for (const [deviceId, entry] of Object.entries(stored)) {
    if (entry && typeof entry.ip === 'string' && Number.isInteger(entry.port) && entry.port > 0) {
      result[deviceId] = { ip: entry.ip, port: Number(entry.port) }
    }
  }
  return result
}

/** 记录对端服务地址（移动端配对后写入，桌面端「立即同步」据此主动连对端）。 */
export function writePeerEndpoint(db: DatabaseSync, peerDeviceId: string, endpoint: PeerEndpointRecord): void {
  writeSetting(db, PEER_ENDPOINTS_KEY, { ...readPeerEndpoints(db), [peerDeviceId]: endpoint })
}

export function deletePeerEndpoint(db: DatabaseSync, peerDeviceId: string): void {
  const next = readPeerEndpoints(db)
  delete next[peerDeviceId]
  writeSetting(db, PEER_ENDPOINTS_KEY, next)
}

export function resolvePeerEndpoint(
  db: DatabaseSync,
  peerDeviceId: string,
): { baseUrl: string; peerToken: string; peerDeviceId: string } | null {
  const endpoint = readPeerEndpoints(db)[peerDeviceId]
  if (!endpoint) return null
  const row = db.prepare('SELECT peer_token FROM sync_state WHERE peer_device_id = ?').get(peerDeviceId) as
    | { peer_token: string | null }
    | undefined
  if (!row || !row.peer_token) return null
  return {
    baseUrl: `http://${endpoint.ip}:${endpoint.port}`,
    peerToken: row.peer_token,
    peerDeviceId,
  }
}
