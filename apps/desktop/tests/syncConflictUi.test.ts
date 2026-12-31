import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { ConflictLog } from '@allegro/core'

import { afterAll, describe, expect, it } from 'vitest'

import { listConflictViews } from '../electron/sync/conflictQueryService'
import { countUnresolvedConflicts, persistConflict } from '../electron/sync/conflictStore'
import { listPeers, upsertPeer, updatePeerState } from '../electron/sync/peers'
import { resolveConflictAndApply } from '../electron/sync/resolutionService'
import { writeSetting } from '../electron/services/settingsService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const dirs: string[] = []
const dbs: DatabaseSync[] = []

afterAll(() => {
  for (const db of dbs) db.close()
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function createDb(): DatabaseSync {
  const dir = mkdtempSync(join(tmpdir(), 'allegro-sync-conflicts-'))
  dirs.push(dir)
  const db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('COMMIT')
  db.exec('PRAGMA user_version = 3')
  writeSetting(db, 'sync.identity', {
    device_id: 'dev_desktop_01',
    device_name: 'Desktop',
    created_at: '2026-01-01T00:00:00.000Z',
  })
  dbs.push(db)
  return db
}

function seedProduct(db: DatabaseSync): void {
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, sygnatura_manual_override, name, brand, stock, category_params,
       product_status, created_at, updated_at)
     VALUES ('p1', 'S1', 0, 'Local', 'Marka', 1, '{}', 'ready', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
  ).run()
}

function conflictOf(input: {
  id: string
  field: string
  local: unknown
  remote: unknown
  createdAt: string
}): ConflictLog {
  return {
    conflict_id: input.id,
    entity_type: 'product',
    entity_id: 'p1',
    field: input.field,
    base_value: null,
    local_value: input.local,
    remote_value: input.remote,
    local_changed_at: input.createdAt,
    remote_changed_at: input.createdAt,
    local_device_id: 'dev_desktop_01',
    remote_device_id: 'dev_mobile_01',
    local_seq: 2,
    remote_seq: 3,
    status: 'unresolved',
    resolution: null,
    resolved_value: null,
    resolved_at: null,
    created_at: input.createdAt,
    updated_at: input.createdAt,
  }
}

describe('冲突列表查询', () => {
  it('对端设备名取冲突时刻的改名快照', () => {
    const db = createDb()
    upsertPeer(db, {
      deviceId: 'dev_mobile_01',
      deviceName: 'Phone Old',
      peerToken: 't1',
      now: '2026-01-01T00:00:00.000Z',
    })
    upsertPeer(db, {
      deviceId: 'dev_mobile_01',
      deviceName: 'Phone New',
      peerToken: 't2',
      now: '2026-01-02T00:00:00.000Z',
    })
    persistConflict(db, conflictOf({ id: 'c1', field: 'name', local: 'A', remote: 'B', createdAt: '2026-01-01T12:00:00.000Z' }))
    persistConflict(db, conflictOf({ id: 'c2', field: 'brand', local: 'A', remote: 'B', createdAt: '2026-01-02T12:00:00.000Z' }))

    const views = listConflictViews(db, 'unresolved')
    expect(views).toHaveLength(2)
    expect(views.find((item) => item.conflict_id === 'c1')?.peer_name).toBe('Phone Old')
    expect(views.find((item) => item.conflict_id === 'c2')?.peer_name).toBe('Phone New')
  })
})

describe('三种 resolution 落库与解封', () => {
  it('keep_local / keep_remote / manual 依次解决后 unresolved=0、peer 回到 idle，重复解决幂等', () => {
    const db = createDb()
    seedProduct(db)
    upsertPeer(db, { deviceId: 'dev_mobile_01', deviceName: 'Phone', peerToken: 't', now: '2026-01-01T00:00:00.000Z' })
    updatePeerState(db, 'dev_mobile_01', { sync_status: 'blocked_by_conflict' }, '2026-01-01T00:00:00.000Z')

    persistConflict(db, conflictOf({ id: 'c_name', field: 'name', local: 'Local', remote: 'Remote', createdAt: '2026-01-01T12:00:00.000Z' }))
    persistConflict(db, conflictOf({ id: 'c_brand', field: 'brand', local: 'Marka', remote: 'Brand', createdAt: '2026-01-01T12:01:00.000Z' }))
    persistConflict(db, conflictOf({ id: 'c_stock', field: 'stock', local: 1, remote: 5, createdAt: '2026-01-01T12:02:00.000Z' }))
    expect(countUnresolvedConflicts(db)).toBe(3)

    const keepLocal = resolveConflictAndApply(db, {
      conflictId: 'c_name',
      resolution: 'keep_local',
      localDeviceId: 'dev_desktop_01',
      now: '2026-01-01T13:00:00.000Z',
    })
    expect(keepLocal.unresolved).toBe(2)
    expect(keepLocal.unlocked).toBe(false)

    const keepRemote = resolveConflictAndApply(db, {
      conflictId: 'c_brand',
      resolution: 'keep_remote',
      localDeviceId: 'dev_desktop_01',
      now: '2026-01-01T13:01:00.000Z',
    })
    expect(keepRemote.unresolved).toBe(1)
    expect(db.prepare('SELECT brand FROM products WHERE product_id = ?').get('p1')).toMatchObject({ brand: 'Brand' })

    const manual = resolveConflictAndApply(db, {
      conflictId: 'c_stock',
      resolution: 'manual',
      manual_value: 3,
      localDeviceId: 'dev_desktop_01',
      now: '2026-01-01T13:02:00.000Z',
    })
    expect(manual.unresolved).toBe(0)
    expect(manual.unlocked).toBe(true)
    expect(db.prepare('SELECT stock FROM products WHERE product_id = ?').get('p1')).toMatchObject({ stock: 3 })
    expect(listPeers(db)[0].sync_status).toBe('idle')

    // 重复解决幂等：不再写字段、不再报错
    const again = resolveConflictAndApply(db, {
      conflictId: 'c_stock',
      resolution: 'keep_local',
      localDeviceId: 'dev_desktop_01',
      now: '2026-01-01T13:03:00.000Z',
    })
    expect(again.appliedFields).toEqual([])
    expect(again.unresolved).toBe(0)
    expect(listConflictViews(db, 'unresolved')).toHaveLength(0)
    const resolved = db.prepare('SELECT resolution, status FROM conflict_logs WHERE conflict_id = ?').get('c_stock')
    expect(resolved).toMatchObject({ resolution: 'manual', status: 'resolved' })
  })
})
