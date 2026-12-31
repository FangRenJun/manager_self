import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import schemaSql from '@allegro/core/db/schema.sql?raw'

import { logFieldChange as desktopLogFieldChange } from '../../desktop/electron/services/logService'
import { writeSetting as desktopWriteSetting } from '../../desktop/electron/services/settingsService'
import {
  readPeerEndpoints as readDesktopPeerEndpoints,
  resolvePeerEndpoint,
} from '../../desktop/electron/sync/peerEndpoints'
import { generatePairToken } from '../../desktop/electron/sync/pairingService'
import { startSyncServer } from '../../desktop/electron/sync/runtime'
import type { SyncServerRuntime } from '../../desktop/electron/sync/runtime'

import { createProduct, getProductDetail } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import { listPeers, readPeerEndpoints, resolvePeer } from '../src/sync/peerState'
import { parsePairScan, pairWithDesktop } from '../src/sync/pairing'
import { runMobileSync } from '../src/sync/runSync'
import { createReadyDb } from './helpers/nodeDb'

import { afterAll, describe, expect, it } from 'vitest'

const DESKTOP_DEVICE_ID = 'dev_desktop_01'
const NOW = '2026-01-01T00:00:00.000Z'

const dirs: string[] = []
const desktopDbs: DatabaseSync[] = []
const runtimes: SyncServerRuntime[] = []

afterAll(async () => {
  for (const runtime of runtimes) await runtime.close()
  for (const db of desktopDbs) db.close()
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function createDesktopDb(): DatabaseSync {
  const dir = mkdtempSync(join(tmpdir(), 'allegro-mobile-e2e-'))
  dirs.push(dir)
  const db = new DatabaseSync(join(dir, 'desktop.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 3')
  desktopWriteSetting(db, 'sync.identity', {
    device_id: DESKTOP_DEVICE_ID,
    device_name: 'Desktop',
    created_at: NOW,
  })
  desktopDbs.push(db)
  return db
}

describe('T175 桌面 ↔ 移动 真机链路（配对 + 双向增量）', () => {
  it('扫码串配对后移动端新建商品推送到桌面，桌面改价再拉回移动端', async () => {
    const desktopDb = createDesktopDb()
    const desktopDir = dirs[dirs.length - 1]
    const runtime = await startSyncServer({ db: desktopDb, userDataDir: desktopDir, broadcast: false })
    runtimes.push(runtime)

    const mobile = await createReadyDb()
    try {
      const identity = await getIdentity(mobile.db, NOW)
      const token = generatePairToken(desktopDb)

      // 1) 扫码串 → /pair：移动端写 sync_state + sync.peer_endpoints，桌面端写 sync_state
      const outcome = await pairWithDesktop(mobile.db, {
        payload: parsePairScan(
          `allegro-sync://127.0.0.1:${runtime.port}?token=${token.token}&device=${DESKTOP_DEVICE_ID}`,
        ),
        identity,
        deviceName: 'Pixel 8',
        localEndpoint: { ip: '192.168.1.50', port: 9600 },
        now: NOW,
      })
      expect(outcome.desktop_device_id).toBe(DESKTOP_DEVICE_ID)
      expect(await readPeerEndpoints(mobile.db)).toEqual({
        [DESKTOP_DEVICE_ID]: { ip: '127.0.0.1', port: runtime.port },
      })
      // 桌面侧同一时刻写自己的 sync.peer_endpoints（对端自报地址时）与 sync_state
      expect(readDesktopPeerEndpoints(desktopDb)).toEqual({
        [identity.device_id]: { ip: '192.168.1.50', port: 9600 },
      })
      expect(resolvePeerEndpoint(desktopDb, identity.device_id)).toMatchObject({
        baseUrl: 'http://192.168.1.50:9600',
        peerDeviceId: identity.device_id,
      })
      const desktopPeer = desktopDb
        .prepare('SELECT peer_device_id, peer_name, peer_token FROM sync_state WHERE peer_device_id = ?')
        .get(identity.device_id) as { peer_device_id: string; peer_name: string; peer_token: string } | undefined
      expect(desktopPeer).toMatchObject({ peer_device_id: identity.device_id, peer_name: 'Pixel 8' })
      expect(desktopPeer?.peer_token.length).toBeGreaterThan(0)

      const peer = await resolvePeer(mobile.db, DESKTOP_DEVICE_ID)
      expect(peer).not.toBeNull()

      // 2) 移动端新建 → 推送到桌面
      const created = await createProduct(mobile.db, {
        deviceId: identity.device_id,
        input: { name: 'Rower górski' },
        now: '2026-01-02T00:00:00.000Z',
      })
      const firstRun = await runMobileSync(mobile.db, {
        localDeviceId: identity.device_id,
        peer: peer as NonNullable<typeof peer>,
        now: '2026-01-02T00:00:00.000Z',
      })
      expect(firstRun.pushed).toBe(1)
      expect(firstRun.blocked).toBe(false)

      const desktopProduct = desktopDb
        .prepare('SELECT product_id, sygnatura, name FROM products WHERE product_id = ?')
        .get(created.productId) as { product_id: string; sygnatura: string; name: string } | undefined
      expect(desktopProduct).toMatchObject({ product_id: created.productId, sygnatura: created.sygnatura })
      const desktopRemoteLogs = desktopDb
        .prepare("SELECT COUNT(*) AS total FROM change_logs WHERE source = 'remote'")
        .get() as { total: number }
      expect(Number(desktopRemoteLogs.total)).toBeGreaterThan(0)
      expect((await listPeers(mobile.db))[0].last_sent_seq).toBeGreaterThan(0)

      // 3) 桌面改价 → 移动端拉取
      desktopDb
        .prepare('UPDATE products SET price_minor = ?, updated_at = ? WHERE product_id = ?')
        .run(25999, '2026-01-03T00:00:00.000Z', created.productId)
      desktopLogFieldChange(desktopDb, {
        entity_type: 'product',
        entity_id: created.productId,
        field: 'price',
        action: 'update',
        old_value: null,
        new_value: 25999,
        device_id: DESKTOP_DEVICE_ID,
        source: 'desktop',
        changed_at: '2026-01-03T00:00:00.000Z',
      })

      const secondRun = await runMobileSync(mobile.db, {
        localDeviceId: identity.device_id,
        peer: await resolvePeer(mobile.db, DESKTOP_DEVICE_ID) as NonNullable<typeof peer>,
        now: '2026-01-03T00:00:00.000Z',
      })
      expect(secondRun.pulled).toBeGreaterThan(0)
      expect(secondRun.applied).toBe(1)
      expect(secondRun.status).toBe('success')

      const detail = await getProductDetail(mobile.db, created.productId)
      expect(detail?.product.price).toBe(259.99)
      const remoteLog = detail?.changeLogs.find((log) => log.field === 'price')
      expect(remoteLog?.source).toBe('remote')
      expect(remoteLog?.device_id).toBe(identity.device_id)

      const mobilePeer = await listPeers(mobile.db)
      expect(mobilePeer[0].last_received_seq).toBeGreaterThanOrEqual(2)
      expect(mobilePeer[0].sync_status).toBe('success')
    } finally {
      mobile.close()
    }
  })
})
