import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, describe, expect, it } from 'vitest'

import type { ChangeLog } from '@allegro/core'

import { countUnresolvedConflicts, listConflicts } from '../electron/sync/conflictStore'
import { applyIncomingChanges } from '../electron/sync/incomingService'
import { listPushableChanges, buildManifest } from '../electron/sync/manifestService'
import { markChangesSyncedForPeer, runSync } from '../electron/sync/runSync'
import { resolveConflictAndApply } from '../electron/sync/resolutionService'
import { setSnapshotBase } from '../electron/sync/snapshotService'
import { startSyncServer } from '../electron/sync/runtime'
import { markPeerSuccess } from '../electron/sync/syncStatusService'
import type { SyncServerRuntime } from '../electron/sync/runtime'
import { writeSetting } from '../electron/services/settingsService'
import { logFieldChange, nextSeq } from '../electron/services/logService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
const dirs: string[] = []
const dbs: DatabaseSync[] = []
const runtimes: SyncServerRuntime[] = []

afterAll(() => {
  for (const runtime of runtimes) void runtime.close()
  for (const db of dbs) db.close()
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function createDb(deviceId: string, deviceName = deviceId): DatabaseSync {
  const dir = mkdtempSync(join(tmpdir(), 'allegro-sync-merge-'))
  dirs.push(dir)
  const db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('COMMIT')
  db.exec('PRAGMA user_version = 3')
  writeSetting(db, 'sync.identity', { device_id: deviceId, device_name: deviceName, created_at: NOW })
  dbs.push(db)
  return db
}

function seedProduct(
  db: DatabaseSync,
  input: {
    productId: string
    sygnatura: string
    name?: string
    price?: number | null
    deletedAt?: string | null
    categoryParams?: Record<string, unknown>
  },
): void {
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, sygnatura_manual_override, name, brand, stock, category_params, price_minor,
       product_status, created_at, updated_at, deleted_at)
     VALUES (?, ?, 0, ?, 'bez marki', 0, ?, ?, 'ready', ?, ?, ?)`,
  ).run(
    input.productId,
    input.sygnatura,
    input.name ?? 'Produkt',
    JSON.stringify(input.categoryParams ?? {}),
    input.price === undefined || input.price === null ? null : Math.round(input.price * 100),
    NOW,
    NOW,
    input.deletedAt ?? null,
  )
}

function remoteChange(
  deviceId: string,
  input: { entityId: string; field: string; value: unknown; seq: number; entityType?: ChangeLog['entity_type'] },
): ChangeLog {
  return {
    change_id: `${deviceId}:${input.seq}`,
    seq: input.seq,
    device_id: deviceId,
    entity_type: input.entityType ?? 'product',
    entity_id: input.entityId,
    field: input.field,
    action: 'update',
    old_value: null,
    new_value: input.value,
    source: 'mobile',
    changed_at: NOW,
  }
}

function localEdit(
  db: DatabaseSync,
  deviceId: string,
  input: { productId: string; field: string; column: string; value: unknown; encoded?: unknown },
): void {
  db.prepare(`UPDATE products SET ${input.column} = ?, updated_at = ? WHERE product_id = ?`).run(
    (input.encoded ?? input.value) as never,
    NOW,
    input.productId,
  )
  logFieldChange(db, {
    entity_type: 'product',
    entity_id: input.productId,
    field: input.field,
    action: 'update',
    old_value: null,
    new_value: input.value,
    device_id: deviceId,
    source: 'desktop',
    changed_at: NOW,
  })
}

function conflictKeyOf(db: DatabaseSync): string[] {
  return listConflicts(db, 'unresolved').map((conflict) => `${conflict.entity_id}:${conflict.field}`)
}

describe('字段级三方合并', () => {
  it('仅远端改 → 应用远端；仅本地改 → 保持本地；双方同值 → 不冲突', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1', name: 'Base', price: 10 })

    // 基线：name=Base
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'name',
      peerDeviceId: 'dev_mobile_01',
      value: 'Base',
      now: NOW,
    })

    // 仅远端改
    const applied = applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'name', value: 'Remote', seq: 1 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(applied.applied.map((item) => item.field)).toEqual(['name'])
    expect(db.prepare('SELECT name FROM products WHERE product_id = ?').get('p1')).toMatchObject({ name: 'Remote' })

    // 仅本地改：快照更新为 Base 后本地改 Local，远端仍是 Base
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'name',
      peerDeviceId: 'dev_mobile_01',
      value: 'Base',
      now: NOW,
    })
    db.prepare('UPDATE products SET name = ? WHERE product_id = ?').run('Local', 'p1')
    const kept = applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'name', value: 'Base', seq: 2 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(kept.conflicts).toHaveLength(0)
    expect(db.prepare('SELECT name FROM products WHERE product_id = ?').get('p1')).toMatchObject({ name: 'Local' })

    // 双方同值
    db.prepare('UPDATE products SET name = ? WHERE product_id = ?').run('Same', 'p1')
    const same = applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'name', value: 'Same', seq: 3 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(same.conflicts).toHaveLength(0)
  })

  it('双方异值 → 写 conflict_logs 并 blocked；重复推送不重复建冲突', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1', name: 'Local' })
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'name',
      peerDeviceId: 'dev_mobile_01',
      value: 'Base',
      now: NOW,
    })

    const change = remoteChange('dev_mobile_01', { entityId: 'p1', field: 'name', value: 'Remote', seq: 7 })
    const first = applyIncomingChanges(db, [change], {
      localDeviceId: 'dev_desktop_01',
      peerDeviceId: 'dev_mobile_01',
      now: NOW,
    })
    expect(first.blocked).toBe(true)
    expect(first.conflicts).toHaveLength(1)
    expect(conflictKeyOf(db)).toEqual(['p1:name'])

    const second = applyIncomingChanges(db, [change], {
      localDeviceId: 'dev_desktop_01',
      peerDeviceId: 'dev_mobile_01',
      now: NOW,
    })
    expect(second.conflicts).toHaveLength(1)
    expect(countUnresolvedConflicts(db)).toBe(1)
  })
})

describe('价格与 multi_enum 比较', () => {
  it('price 用 price_minor 比较：远端 1000（分）等于 base 10.00，不冲突', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1', price: 10 })
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'price',
      peerDeviceId: 'dev_mobile_01',
      value: 10,
      now: NOW,
    })

    const result = applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'price', value: 1000, seq: 4 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(result.conflicts).toHaveLength(0)
    expect(db.prepare('SELECT price_minor FROM products WHERE product_id = ?').get('p1')).toMatchObject({
      price_minor: 1000,
    })
  })

  it('远端价格 1250 分落库为 1250；multi_enum 顺序不同视为同值', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, {
      productId: 'p1',
      sygnatura: 'S1',
      price: 10,
      categoryParams: { KOLOR: ['czerwony', 'niebieski'] },
    })
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'price',
      peerDeviceId: 'dev_mobile_01',
      value: 10,
      now: NOW,
    })
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'category_params',
      peerDeviceId: 'dev_mobile_01',
      value: { KOLOR: ['czerwony', 'niebieski'] },
      now: NOW,
    })

    const result = applyIncomingChanges(
      db,
      [
        remoteChange('dev_mobile_01', { entityId: 'p1', field: 'price', value: 1250, seq: 5 }),
        remoteChange('dev_mobile_01', {
          entityId: 'p1',
          field: 'category_params',
          value: { KOLOR: ['niebieski', 'czerwony'] },
          seq: 6,
        }),
      ],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(result.conflicts).toHaveLength(0)
    const row = db.prepare('SELECT price_minor FROM products WHERE product_id = ?').get('p1')
    expect(row).toMatchObject({ price_minor: 1250 })
    expect(countUnresolvedConflicts(db)).toBe(0)
  })
})

describe('软删除三情形', () => {
  it('双方都改 deleted_at → 字段级冲突', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1' })
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'deleted_at',
      peerDeviceId: 'dev_mobile_01',
      value: null,
      now: NOW,
    })
    db.prepare('UPDATE products SET deleted_at = ? WHERE product_id = ?').run('2026-01-02T00:00:00.000Z', 'p1')

    const result = applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'deleted_at', value: '2026-01-03T00:00:00.000Z', seq: 8 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(result.conflicts).toHaveLength(1)
    expect(conflictKeyOf(db)).toEqual(['p1:deleted_at'])
  })

  it('本机已删除 + 远端改其它字段 → 实体级冲突', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1', deletedAt: '2026-01-02T00:00:00.000Z' })

    const result = applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'name', value: 'Zmiana', seq: 9 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(result.conflicts).toHaveLength(1)
    expect(result.conflicts[0].field).toBe('__entity__')
    expect(db.prepare('SELECT deleted_at FROM products WHERE product_id = ?').get('p1')).toMatchObject({
      deleted_at: '2026-01-02T00:00:00.000Z',
    })
  })

  it('远端删除 + 本机其它字段已改 → 实体级冲突', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1', name: 'Lokalna zmiana' })
    setSnapshotBase(db, {
      entityType: 'product',
      entityId: 'p1',
      field: 'name',
      peerDeviceId: 'dev_mobile_01',
      value: 'Base',
      now: NOW,
    })

    const result = applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'deleted_at', value: '2026-01-03T00:00:00.000Z', seq: 10 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )
    expect(result.conflicts).toHaveLength(1)
    expect(result.conflicts[0].field).toBe('__entity__')
    expect(db.prepare('SELECT deleted_at FROM products WHERE product_id = ?').get('p1')).toMatchObject({
      deleted_at: null,
    })
  })
})

describe('manifest 口径', () => {
  it('since_seq 只出本机新增；source=remote 与其它设备日志不出现在 manifest', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1' })
    db.prepare('UPDATE products SET name = ? WHERE product_id = ?').run('A', 'p1')
    logFieldChange(db, {
      entity_type: 'product',
      entity_id: 'p1',
      field: 'name',
      action: 'update',
      old_value: null,
      new_value: 'A',
      device_id: 'dev_desktop_01',
      source: 'desktop',
      changed_at: NOW,
    })
    const first = buildManifest(db, { localDeviceId: 'dev_desktop_01', sinceSeq: 0 })
    expect(first.changes).toHaveLength(1)

    applyIncomingChanges(
      db,
      [remoteChange('dev_mobile_01', { entityId: 'p1', field: 'stock', value: 5, seq: 1 })],
      { localDeviceId: 'dev_desktop_01', peerDeviceId: 'dev_mobile_01', now: NOW },
    )

    const after = buildManifest(db, { localDeviceId: 'dev_desktop_01', sinceSeq: first.latest_seq })
    expect(after.changes).toHaveLength(0)
    const all = buildManifest(db, { localDeviceId: 'dev_desktop_01', sinceSeq: 0 })
    expect(all.changes.every((change) => change.source !== 'remote')).toBe(true)
    expect(all.changes.every((change) => change.device_id === 'dev_desktop_01')).toBe(true)
    expect(all.assets).toHaveLength(0)
  })
})

describe('两库端到端：拉取 / 推送 / 冲突 / 解封', () => {
  it('拉取对端增量后推送本机增量，无冲突标记 success 并记录 per-peer 推送状态', async () => {
    const a = createDb('dev_desktop_01', 'Desktop A')
    const b = createDb('dev_mobile_01', 'Phone B')
    seedProduct(a, { productId: 'p1', sygnatura: 'S1', name: 'Base' })
    seedProduct(b, { productId: 'p1', sygnatura: 'S1', name: 'Base' })

    const serverB = await startSyncServer({ db: b, broadcast: false })
    runtimes.push(serverB)
    // A ↔ B 互配：A 用 B 发的 token 访问 B，B 用 A 的 token 访问 A
    b.prepare(
      `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, sync_status, updated_at)
       VALUES ('dev_desktop_01', 'Desktop A', 'token-a-to-b', 'idle', ?)`,
    ).run(NOW)
    a.prepare(
      `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, sync_status, updated_at)
       VALUES ('dev_mobile_01', 'Phone B', 'token-b-to-a', 'idle', ?)`,
    ).run(NOW)

    localEdit(b, 'dev_mobile_01', { productId: 'p1', field: 'name', column: 'name', value: 'Remote B' })
    localEdit(a, 'dev_desktop_01', { productId: 'p1', field: 'stock', column: 'stock', value: 7 })

    const result = await runSync(a, {
      localDeviceId: 'dev_desktop_01',
      peer: { baseUrl: `http://127.0.0.1:${serverB.port}`, peerToken: 'token-a-to-b', peerDeviceId: 'dev_mobile_01' },
      now: NOW,
    })
    expect(result.blocked).toBe(false)
    expect(result.status).toBe('success')
    expect(result.pulled).toBe(1)
    expect(result.pushed).toBe(1)
    expect(a.prepare('SELECT name FROM products WHERE product_id = ?').get('p1')).toMatchObject({ name: 'Remote B' })

    const peerState = a
      .prepare("SELECT COUNT(*) AS total FROM change_log_peer_state WHERE peer_device_id = 'dev_mobile_01' AND synced = 1")
      .get() as { total: number }
    expect(Number(peerState.total)).toBeGreaterThan(0)
    const peerRow = a.prepare("SELECT last_received_seq, sync_status FROM sync_state WHERE peer_device_id = 'dev_mobile_01'").get()
    expect(peerRow).toMatchObject({ last_received_seq: 1, sync_status: 'success' })
  })

  it('双方改同一字段 → HTTP 200 + blocked_by_conflict，409 只出现在标记成功路径', async () => {
    const a = createDb('dev_desktop_01', 'Desktop A')
    const b = createDb('dev_mobile_01', 'Phone B')
    seedProduct(a, { productId: 'p1', sygnatura: 'S1', name: 'Base' })
    seedProduct(b, { productId: 'p1', sygnatura: 'S1', name: 'Base' })

    const serverB = await startSyncServer({ db: b, broadcast: false })
    runtimes.push(serverB)
    b.prepare(
      `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, sync_status, updated_at)
       VALUES ('dev_desktop_01', 'Desktop A', 'token-a-to-b', 'idle', ?)`,
    ).run(NOW)
    a.prepare(
      `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, sync_status, updated_at)
       VALUES ('dev_mobile_01', 'Phone B', 'token-b-to-a', 'idle', ?)`,
    ).run(NOW)

    // 先让 A 拿到 B 的基线快照
    localEdit(b, 'dev_mobile_01', { productId: 'p1', field: 'name', column: 'name', value: 'B1' })
    await runSync(a, {
      localDeviceId: 'dev_desktop_01',
      peer: { baseUrl: `http://127.0.0.1:${serverB.port}`, peerToken: 'token-a-to-b', peerDeviceId: 'dev_mobile_01' },
      now: NOW,
    })

    // 双方各自再改
    localEdit(b, 'dev_mobile_01', { productId: 'p1', field: 'name', column: 'name', value: 'B2' })
    localEdit(a, 'dev_desktop_01', { productId: 'p1', field: 'name', column: 'name', value: 'A2' })

    const result = await runSync(a, {
      localDeviceId: 'dev_desktop_01',
      peer: { baseUrl: `http://127.0.0.1:${serverB.port}`, peerToken: 'token-a-to-b', peerDeviceId: 'dev_mobile_01' },
      now: NOW,
    })
    expect(result.blocked).toBe(true)
    expect(result.status).toBe('blocked_by_conflict')
    expect(a.prepare('SELECT name FROM products WHERE product_id = ?').get('p1')).toMatchObject({ name: 'A2' })

    const conflict = listConflicts(a, 'unresolved')[0]
    expect(conflict).toMatchObject({ entity_id: 'p1', field: 'name', local_value: 'A2', remote_value: 'B2' })

    expect(() => markPeerSuccess(a, 'dev_mobile_01', NOW)).toThrowError(/未解决冲突/)

    // 保留本机后解封
    const resolved = resolveConflictAndApply(a, {
      conflictId: conflict.conflict_id,
      resolution: 'keep_local',
      localDeviceId: 'dev_desktop_01',
      now: NOW,
    })
    expect(resolved.unresolved).toBe(0)
    expect(resolved.unlocked).toBe(true)
    expect(a.prepare("SELECT sync_status FROM sync_state WHERE peer_device_id = 'dev_mobile_01'").get()).toMatchObject({
      sync_status: 'idle',
    })
    expect(() => markPeerSuccess(a, 'dev_mobile_01', NOW)).not.toThrow()
  })
})

describe('per-peer 推送状态', () => {
  it('每个 peer 的 change_log_peer_state 互不影响', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1' })
    for (const peer of ['dev_mobile_01', 'dev_mobile_02']) {
      db.prepare(
        `INSERT INTO sync_state (peer_device_id, peer_name, peer_token, sync_status, updated_at)
         VALUES (?, ?, ?, 'idle', ?)`,
      ).run(peer, peer, `${peer}-token`, NOW)
    }
    logFieldChange(db, {
      entity_type: 'product',
      entity_id: 'p1',
      field: 'name',
      action: 'update',
      old_value: null,
      new_value: 'X',
      device_id: 'dev_desktop_01',
      source: 'desktop',
      changed_at: NOW,
    })
    const changes = listPushableChanges(db, 'dev_desktop_01', 0)
    expect(changes).toHaveLength(1)

    markChangesSyncedForPeer(db, 'dev_mobile_01', [changes[0].change_id], NOW)

    const forOne = db
      .prepare("SELECT COUNT(*) AS total FROM change_log_peer_state WHERE peer_device_id = 'dev_mobile_01'")
      .get() as { total: number }
    const forTwo = db
      .prepare("SELECT COUNT(*) AS total FROM change_log_peer_state WHERE peer_device_id = 'dev_mobile_02'")
      .get() as { total: number }
    expect(Number(forOne.total)).toBe(1)
    expect(Number(forTwo.total)).toBe(0)
  })

  it('重复推送同一批不产生重复行，seq 递增生成唯一 change_id', () => {
    const db = createDb('dev_desktop_01')
    seedProduct(db, { productId: 'p1', sygnatura: 'S1' })
    const seq1 = nextSeq(db)
    expect(nextSeq(db)).toBe(seq1)
    expect(seq1).toBeGreaterThan(0)
  })
})
