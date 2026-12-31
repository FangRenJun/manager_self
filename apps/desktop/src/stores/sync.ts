import { defineStore } from 'pinia'

import type {
  ConflictResolution,
  IpcResult,
  SyncConflict,
  SyncLogView,
  SyncOverview,
  SyncPeerRunOutput,
} from '../api'
import { unwrap } from '../util/ipc-result'

/** 只存 UI 状态；配对码、peer、冲突、同步结果全部来自主进程返回的纯对象快照。 */
export const useSyncStore = defineStore('sync', {
  state: () => ({
    overview: null as SyncOverview | null,
    conflicts: [] as SyncConflict[],
    unresolved: 0,
    syncResults: [] as SyncPeerRunOutput[],
    assetMode: 'on_demand' as 'metadata' | 'on_demand' | 'full',
    syncLog: null as SyncLogView | null,
    logLoading: false,
    logError: '',
    loading: false,
    busy: false,
    running: false,
    error: '',
  }),
  getters: {
    identity: (state) => state.overview?.identity ?? null,
    server: (state) => state.overview?.server ?? null,
    peers: (state) => state.overview?.peers ?? [],
    activeToken: (state) => state.overview?.tokens.find((token) => token.used_at === null) ?? null,
    autoPull: (state) => state.overview?.auto_pull_on_enter ?? false,
    blocked: (state) => state.unresolved > 0,
  },
  actions: {
    async load(): Promise<void> {
      this.loading = true
      this.error = ''
      try {
        this.overview = unwrap(await window.allegroAPI.getSyncOverview())
        await this.loadConflicts()
        this.assetMode = unwrap(await window.allegroAPI.getSyncAssetMode()).mode as typeof this.assetMode
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.loading = false
      }
    },
    async loadConflicts(): Promise<void> {
      const data = unwrap(await window.allegroAPI.getSyncConflicts())
      this.conflicts = data.conflicts
      this.unresolved = data.unresolved
    },
    async loadLog(source?: string): Promise<void> {
      this.logLoading = true
      this.logError = ''
      try {
        this.syncLog = unwrap(await window.allegroAPI.getSyncLog(undefined, source))
      } catch (error) {
        this.logError = error instanceof Error ? error.message : String(error)
      } finally {
        this.logLoading = false
      }
    },
    async apply(action: () => Promise<IpcResult<SyncOverview>>): Promise<void> {
      this.busy = true
      this.error = ''
      try {
        this.overview = unwrap(await action())
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.busy = false
      }
    },
    async rename(deviceName: string): Promise<void> {
      await this.apply(() => window.allegroAPI.renameSyncDevice(deviceName))
    },
    async generate(): Promise<void> {
      await this.apply(() => window.allegroAPI.generatePairToken())
    },
    async revoke(token: string): Promise<void> {
      await this.apply(() => window.allegroAPI.revokePairToken(token))
    },
    async revokeAll(): Promise<void> {
      await this.apply(() => window.allegroAPI.revokeAllPairTokens())
    },
    async removePeer(peerDeviceId: string): Promise<void> {
      await this.apply(() => window.allegroAPI.removeSyncPeer(peerDeviceId))
    },
    async setAutoPull(enabled: boolean): Promise<void> {
      await this.apply(() => window.allegroAPI.setSyncAutoPull(enabled))
    },
    async setAssetMode(mode: 'metadata' | 'on_demand' | 'full'): Promise<void> {
      await this.apply(() => window.allegroAPI.setSyncAssetMode(mode))
      this.assetMode = mode
    },
    async runSync(peerDeviceId?: string): Promise<void> {
      this.running = true
      this.error = ''
      try {
        const data = unwrap(await window.allegroAPI.runSync(peerDeviceId))
        this.syncResults = data.results
        this.overview = data.overview
        await this.loadConflicts()
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.running = false
      }
    },
    async resolve(conflictId: string, resolution: ConflictResolution, manualValue?: unknown): Promise<void> {
      this.busy = true
      this.error = ''
      try {
        const data = unwrap(await window.allegroAPI.resolveSyncConflict(conflictId, resolution, manualValue))
        this.unresolved = data.unresolved
        this.conflicts = data.conflicts
        this.overview = data.overview
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.busy = false
      }
    },
    async fetchAsset(assetId: string): Promise<void> {
      unwrap(await window.allegroAPI.fetchSyncAsset(assetId))
    },
  },
})
