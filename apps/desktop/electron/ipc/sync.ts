import { ipcMain } from 'electron'

import type { ConflictResolution } from '@allegro/core'

import type { DatabaseHandle } from '../db/connection'
import { ServiceError } from '../services/errors'
import { fetchAssetById, readAssetMode, writeAssetMode } from '../sync/assetTransferService'
import type { SyncAssetMode } from '../sync/assetTransferService'
import { listConflictViews } from '../sync/conflictQueryService'
import { countUnresolvedConflicts } from '../sync/conflictStore'
import { getIdentity, renameDevice } from '../sync/identity'
import { buildSyncOverview, writeSyncSettings } from '../sync/overview'
import {
  generatePairToken,
  revokeAllPairTokens,
  revokePairToken,
} from '../sync/pairingService'
import { deletePeerEndpoint, readPeerEndpoints, resolvePeerEndpoint } from '../sync/peerEndpoints'
import { listPeers, removePeer } from '../sync/peers'
import { resolveConflictAndApply } from '../sync/resolutionService'
import { buildSyncLog } from '../sync/syncLogService'
import { runSync } from '../sync/runSync'
import type { SyncRunResult } from '../sync/runSync'
import { wrap, wrapAsync } from './result'

const RESOLUTIONS: ConflictResolution[] = ['keep_local', 'keep_remote', 'manual']

export interface SyncPeerRunOutput {
  peer_device_id: string
  peer_name: string
  ok: boolean
  result?: SyncRunResult
  error?: { code: string; message: string }
}

/** `getServer` 在同步服务尚未启动时返回 `null`（配对页显示“服务未启动”）。 */
export function registerSyncIpc(
  getDb: () => DatabaseHandle,
  getServer: () => { port: number; lanIp: string } | null,
  getUserDataDir: () => string,
): void {
  const overview = (): ReturnType<typeof buildSyncOverview> => buildSyncOverview(getDb().db, getServer())
  const localDeviceId = (): string => getIdentity(getDb().db).device_id

  ipcMain.handle('sync:overview', () => wrapAsync(() => overview()))

  ipcMain.handle('sync:renameDevice', (_event, payload: { deviceName?: string }) =>
    wrapAsync(async () => {
      renameDevice(getDb().db, String(payload?.deviceName ?? ''))
      return overview()
    }),
  )

  ipcMain.handle('sync:generatePairToken', () =>
    wrapAsync(async () => {
      generatePairToken(getDb().db)
      return overview()
    }),
  )

  ipcMain.handle('sync:revokePairToken', (_event, payload: { token?: string }) =>
    wrapAsync(async () => {
      revokePairToken(getDb().db, String(payload?.token ?? ''))
      return overview()
    }),
  )

  ipcMain.handle('sync:revokeAllPairTokens', () =>
    wrapAsync(async () => {
      revokeAllPairTokens(getDb().db)
      return overview()
    }),
  )

  ipcMain.handle('sync:removePeer', (_event, payload: { peerDeviceId?: string }) =>
    wrapAsync(async () => {
      const peerDeviceId = String(payload?.peerDeviceId ?? '')
      removePeer(getDb().db, peerDeviceId)
      deletePeerEndpoint(getDb().db, peerDeviceId)
      return overview()
    }),
  )

  ipcMain.handle('sync:setAutoPull', (_event, payload: { enabled?: boolean }) =>
    wrapAsync(async () => {
      writeSyncSettings(getDb().db, { auto_pull_on_enter: Boolean(payload?.enabled) })
      return overview()
    }),
  )

  ipcMain.handle('sync:setAssetMode', (_event, payload: { mode?: string }) =>
    wrapAsync(async () => {
      const mode = String(payload?.mode ?? '')
      if (mode !== 'metadata' && mode !== 'on_demand' && mode !== 'full') {
        throw new ServiceError('INPUT_INVALID', `未知资产模式：${mode}`)
      }
      writeAssetMode(getDb().db, mode as SyncAssetMode)
      return overview()
    }),
  )

  ipcMain.handle('sync:conflicts', () =>
    wrapAsync(async () => {
      const db = getDb().db
      return {
        conflicts: listConflictViews(db, 'unresolved'),
        unresolved: countUnresolvedConflicts(db),
      }
    }),
  )

  ipcMain.handle('sync:log', (_event, payload: { limit?: number; source?: string }) =>
    wrap(() =>
      buildSyncLog(getDb().db, {
        limit: payload?.limit,
        source: payload?.source,
      }),
    ),
  )

  ipcMain.handle(
    'sync:resolveConflict',
    (_event, payload: { conflictId?: string; resolution?: string; manualValue?: unknown }) =>
      wrapAsync(async () => {
        const resolution = String(payload?.resolution ?? '') as ConflictResolution
        if (!RESOLUTIONS.includes(resolution)) {
          throw new ServiceError('INPUT_INVALID', `未知解决方式：${payload?.resolution}`)
        }
        const db = getDb().db
        const outcome = resolveConflictAndApply(db, {
          conflictId: String(payload?.conflictId ?? ''),
          resolution,
          manual_value: payload?.manualValue,
          localDeviceId: localDeviceId(),
        })
        return {
          resolved: outcome.conflict,
          applied_fields: outcome.appliedFields,
          unresolved: outcome.unresolved,
          unlocked: outcome.unlocked,
          conflicts: listConflictViews(db, 'unresolved'),
          overview: await overview(),
        }
      }),
  )

  ipcMain.handle('sync:runSync', (_event, payload: { peerDeviceId?: string }) =>
    wrapAsync(async () => {
      const db = getDb().db
      const endpoints = readPeerEndpoints(db)
      const peers = listPeers(db)
      const requested = payload?.peerDeviceId ? String(payload.peerDeviceId) : ''
      const targets = requested
        ? peers.filter((peer) => peer.peer_device_id === requested)
        : peers.filter((peer) => Boolean(endpoints[peer.peer_device_id]))
      if (targets.length === 0) {
        throw new ServiceError('INPUT_INVALID', '没有可同步的对端地址（移动端同步后会自动写入）')
      }

      const results: SyncPeerRunOutput[] = []
      for (const peer of targets) {
        const endpoint = resolvePeerEndpoint(db, peer.peer_device_id)
        if (!endpoint) {
          results.push({
            peer_device_id: peer.peer_device_id,
            peer_name: peer.peer_name,
            ok: false,
            error: { code: 'ENTITY_NOT_FOUND', message: '缺少对端服务地址' },
          })
          continue
        }
        try {
          const result = await runSync(db, {
            localDeviceId: localDeviceId(),
            peer: endpoint,
            userDataDir: getUserDataDir(),
          })
          results.push({ peer_device_id: peer.peer_device_id, peer_name: peer.peer_name, ok: true, result })
        } catch (error) {
          results.push({
            peer_device_id: peer.peer_device_id,
            peer_name: peer.peer_name,
            ok: false,
            error: {
              code: error instanceof ServiceError ? error.code : 'SYNC_REQUEST_FAILED',
              message: error instanceof Error ? error.message : String(error),
            },
          })
        }
      }

      return { results, overview: await overview() }
    }),
  )

  ipcMain.handle('sync:fetchAsset', (_event, payload: { assetId?: string }) =>
    wrapAsync(async () => {
      const db = getDb().db
      const endpoints = readPeerEndpoints(db)
      const peerDeviceId = Object.keys(endpoints)[0]
      if (!peerDeviceId) throw new ServiceError('INPUT_INVALID', '没有已记录的对端地址，无法拉取原图')
      const endpoint = resolvePeerEndpoint(db, peerDeviceId)
      if (!endpoint) throw new ServiceError('ENTITY_NOT_FOUND', '对端已移除，无法拉取原图')
      return fetchAssetById(db, {
        userDataDir: getUserDataDir(),
        peer: endpoint,
        assetId: String(payload?.assetId ?? ''),
      })
    }),
  )

  ipcMain.handle('sync:assetMode', () =>
    wrapAsync(async () => ({ mode: readAssetMode(getDb().db) })),
  )
}
