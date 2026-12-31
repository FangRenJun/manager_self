import type { DatabaseSync } from 'node:sqlite'

import { readSetting, writeSetting } from '../services/settingsService'
import { countUnresolvedConflicts } from './conflictStore'
import { getIdentity } from './identity'
import type { SyncIdentity } from './identity'
import { buildPairUrl, pairQrDataUrl } from './lan'
import { listPairTokens } from './pairingService'
import type { PairTokenRecord } from './pairingService'
import { listPeers } from './peers'
import type { SyncPeerRecord } from './peers'

export interface SyncSettings {
  auto_pull_on_enter: boolean
}

export interface SyncOverviewServer {
  port: number | null
  lan_ip: string
  url: string
  qr_data_url: string
}

export interface SyncOverview {
  identity: SyncIdentity
  server: SyncOverviewServer
  tokens: PairTokenRecord[]
  peers: SyncPeerRecord[]
  auto_pull_on_enter: boolean
  unresolved_conflict_count: number
}

export const SYNC_SETTINGS_KEY = 'sync.settings'

export function readSyncSettings(db: DatabaseSync): SyncSettings {
  const stored = readSetting<Partial<SyncSettings>>(db, SYNC_SETTINGS_KEY)
  return { auto_pull_on_enter: stored?.auto_pull_on_enter === true }
}

export function writeSyncSettings(db: DatabaseSync, patch: Partial<SyncSettings>): SyncSettings {
  const next: SyncSettings = { ...readSyncSettings(db), ...patch }
  writeSetting(db, SYNC_SETTINGS_KEY, next)
  return next
}

/** 配对页一次性取全：本机身份、服务地址与二维码、未用配对码、peer 列表、自动拉取开关。 */
export async function buildSyncOverview(
  db: DatabaseSync,
  server: { port: number; lanIp: string } | null,
): Promise<SyncOverview> {
  const identity = getIdentity(db)
  const tokens = listPairTokens(db)
  const active = tokens.find((token) => token.used_at === null) ?? null
  const url =
    server && active ? buildPairUrl({ ip: server.lanIp, port: server.port, token: active.token, deviceId: identity.device_id }) : ''

  return {
    identity,
    server: {
      port: server?.port ?? null,
      lan_ip: server?.lanIp ?? '',
      url,
      qr_data_url: url.length > 0 ? await pairQrDataUrl(url) : '',
    },
    tokens,
    peers: listPeers(db),
    auto_pull_on_enter: readSyncSettings(db).auto_pull_on_enter,
    unresolved_conflict_count: countUnresolvedConflicts(db),
  }
}
