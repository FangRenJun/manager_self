import type { ConflictLog, ConflictResolution } from '@allegro/core/web'
import { defineStore } from 'pinia'
import { ref } from 'vue'

import { getAppDb } from '../db/appDb'
import { countUnresolvedConflicts, listConflicts } from '../sync/conflicts'
import { getIdentity, renameDevice } from '../sync/identity'
import type { MobileIdentity } from '../sync/identity'
import { parsePairScan, parseManualAddress, assertPairCode, pairWithDesktop } from '../sync/pairing'
import type { PairScanPayload } from '../sync/pairing'
import { listPeers, readPeerEndpoints, resolvePeer } from '../sync/peerState'
import type { MobilePeer, PeerEndpointRecord } from '../sync/peerState'
import { resolveMobileConflict } from '../sync/resolution'
import { runMobileSync } from '../sync/runSync'
import type { MobileSyncResult } from '../sync/runSync'
import { pluginScannerPort, probeScanner, scanPairCode } from '../sync/scanner'
import type { ScannerPort } from '../sync/scanner'

export const useSyncStore = defineStore('sync', () => {
  const identity = ref<MobileIdentity | null>(null)
  const peers = ref<MobilePeer[]>([])
  const endpoints = ref<Record<string, PeerEndpointRecord>>({})
  const conflicts = ref<ConflictLog[]>([])
  const unresolved = ref(0)
  const results = ref<Record<string, MobileSyncResult>>({})
  const error = ref('')
  const notice = ref('')
  const running = ref(false)
  const scannerAvailable = ref(false)
  const scanning = ref(false)

  async function load(port: ScannerPort = pluginScannerPort): Promise<void> {
    error.value = ''
    try {
      const db = await getAppDb()
      identity.value = await getIdentity(db)
      peers.value = await listPeers(db)
      endpoints.value = await readPeerEndpoints(db)
      unresolved.value = await countUnresolvedConflicts(db)
      conflicts.value = await listConflicts(db)
      const probe = await probeScanner(port)
      scannerAvailable.value = probe.available
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载同步状态失败'
    }
  }

  async function saveDeviceName(name: string): Promise<void> {
    const db = await getAppDb()
    identity.value = await renameDevice(db, name)
  }

  /** 扫码内容（`allegro-sync://...`）或手输「IP:端口 + 6 位配对码」两种入口。 */
  async function pair(input: { scan?: string; address?: string; code?: string }): Promise<boolean> {
    error.value = ''
    notice.value = ''
    try {
      const db = await getAppDb()
      let payload: PairScanPayload
      if (input.scan && input.scan.trim().length > 0) {
        payload = parsePairScan(input.scan)
      } else {
        const endpoint = parseManualAddress(input.address ?? '')
        payload = {
          ip: endpoint.ip,
          port: endpoint.port,
          token: assertPairCode(input.code ?? ''),
          desktopDeviceId: null,
        }
      }
      const outcome = await pairWithDesktop(db, { payload, identity: identity.value ?? undefined })
      notice.value = `已配对 ${outcome.desktop_name || outcome.desktop_device_id}（${outcome.endpoint.ip}:${outcome.endpoint.port}）`
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '配对失败'
      return false
    }
  }

  /** 相机扫一张配对二维码；识别成功后走与粘贴入口完全相同的 `pair({ scan })` 链路。 */
  async function pairByScan(port: ScannerPort = pluginScannerPort): Promise<boolean> {
    error.value = ''
    notice.value = ''
    scanning.value = true
    try {
      const outcome = await scanPairCode(port)
      if (!outcome.ok) {
        error.value = outcome.message
        return false
      }
      return await pair({ scan: outcome.raw })
    } finally {
      scanning.value = false
    }
  }

  async function syncAll(): Promise<void> {
    error.value = ''
    notice.value = ''
    running.value = true
    try {
      const db = await getAppDb()
      const current = identity.value ?? (await getIdentity(db))
      identity.value = current
      const next: Record<string, MobileSyncResult> = {}
      for (const peer of await listPeers(db)) {
        const resolved = await resolvePeer(db, peer.peer_device_id)
        if (!resolved) {
          error.value = `「${peer.peer_name || peer.peer_device_id}」缺少地址或 token，请重新配对`
          continue
        }
        try {
          next[peer.peer_device_id] = await runMobileSync(db, {
            localDeviceId: current.device_id,
            peer: resolved,
          })
        } catch (cause) {
          error.value = `「${peer.peer_name || peer.peer_device_id}」同步失败：${
            cause instanceof Error ? cause.message : '未知错误'
          }`
        }
      }
      results.value = next
      notice.value = Object.keys(next).length > 0 ? '同步完成' : ''
      await load()
    } finally {
      running.value = false
    }
  }

  async function resolve(
    conflictId: string,
    resolution: ConflictResolution,
    manualValue?: unknown,
  ): Promise<void> {
    error.value = ''
    try {
      const db = await getAppDb()
      const current = identity.value ?? (await getIdentity(db))
      await resolveMobileConflict(db, {
        conflictId,
        resolution,
        manual_value: manualValue,
        localDeviceId: current.device_id,
      })
      await load()
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '冲突处理失败'
    }
  }

  return {
    identity,
    peers,
    endpoints,
    conflicts,
    unresolved,
    results,
    error,
    notice,
    running,
    scannerAvailable,
    scanning,
    load,
    saveDeviceName,
    pair,
    pairByScan,
    syncAll,
    resolve,
  }
})
