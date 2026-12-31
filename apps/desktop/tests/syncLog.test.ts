import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, describe, expect, it } from 'vitest'

import { logFieldChange } from '../electron/services/logService'
import { writeSetting } from '../electron/services/settingsService'
import { ServiceError } from '../electron/services/errors'
import { updatePeerState, upsertPeer } from '../electron/sync/peers'
import { buildSyncLog } from '../electron/sync/syncLogService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
const dirs: string[] = []
const dbs: DatabaseSync[] = []

afterAll(() => {
  for (const db of dbs) db.close()
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function createDb(deviceId = 'dev_desktop_01'): DatabaseSync {
  const dir = mkdtempSync(join(tmpdir(), 'allegro-sync-log-'))
  dirs.push(dir)
  const db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('COMMIT')
  db.exec('PRAGMA user_version = 3')
  writeSetting(db, 'sync.identity', { device_id: deviceId, device_name: 'Desktop', created_at: NOW })
  dbs.push(db)
  return db
}

function seedChange(
  db: DatabaseSync,
  input: { field?: string; source?: 'desktop' | 'mobile' | 'import' | 'pack' | 'remote'; deviceId?: string; seq?: number } = {},
): void {
  logFieldChange(db, {
    entity_type: 'product',
    entity_id: 'p1',
    field: input.field ?? 'price',
    action: 'update',
    old_value: input.seq === undefined ? 100 : { n: input.seq },
    new_value: input.seq === undefined ? 200 : { n: input.seq + 1 },
    device_id: input.deviceId ?? 'dev_desktop_01',
    source: input.source ?? 'desktop',
    changed_at: NOW,
  })
}

describe('同步日志服务', () => {
  it('T210 对端水位透传，待推送条数按 seq > last_sent_seq 计算', () => {
    const db = createDb()
    upsertPeer(db, { deviceId: 'dev_mobile_01', deviceName: 'Phone B', peerToken: 'tk1', now: NOW })
    upsertPeer(db, { deviceId: 'dev_mobile_02', deviceName: 'Phone C', peerToken: 'tk2', now: NOW })
    for (let i = 0; i < 5; i += 1) seedChange(db)
    updatePeerState(db, 'dev_mobile_01', { last_sent_seq: 3, sync_status: 'success', last_sync_at: '2026-01-02T00:00:00.000Z' }, NOW)

    const view = buildSyncLog(db)
    const peerA = view.peers.find((peer) => peer.peer_device_id === 'dev_mobile_01')
    const peerB = view.peers.find((peer) => peer.peer_device_id === 'dev_mobile_02')
    expect(peerA).toBeTruthy()
    expect(peerA!.sync_status).toBe('success')
    expect(peerA!.last_sync_at).toBe('2026-01-02T00:00:00.000Z')
    expect(peerA!.pending_count).toBe(2)
    expect(peerB!.pending_count).toBe(5)
    expect(peerB!.sync_status).toBe('idle')
  })

  it('T211 日志按 seq 倒序、limit 截断，值反序列化且标记本机来源', () => {
    const db = createDb()
    for (let i = 1; i <= 5; i += 1) seedChange(db, { seq: i })

    const view = buildSyncLog(db, { limit: 3 })
    expect(view.entries.length).toBe(3)
    expect(view.entries.map((entry) => entry.seq)).toEqual([5, 4, 3])
    const top = view.entries[0]!
    expect(top.old_value).toEqual({ n: 5 })
    expect(top.new_value).toEqual({ n: 6 })
    expect(top.is_local).toBe(true)
    expect(top.action).toBe('update')
    expect(view.local_device_id).toBe('dev_desktop_01')
  })

  it('T212 按来源过滤；未知来源抛 INPUT_INVALID', () => {
    const db = createDb()
    seedChange(db, { source: 'desktop' })
    seedChange(db, { source: 'remote', deviceId: 'dev_mobile_01' })
    seedChange(db, { source: 'remote', deviceId: 'dev_mobile_01' })

    const remote = buildSyncLog(db, { source: 'remote' })
    expect(remote.entries.length).toBe(2)
    expect(remote.entries.every((entry) => entry.source === 'remote')).toBe(true)
    expect(remote.entries.every((entry) => !entry.is_local)).toBe(true)

    let caught: unknown = null
    try {
      buildSyncLog(db, { source: 'nope' })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(ServiceError)
    expect((caught as ServiceError).code).toBe('INPUT_INVALID')
  })

  it('T213 未解决冲突数随 conflict_logs 变化', () => {
    const db = createDb()
    expect(buildSyncLog(db).unresolved_conflict_count).toBe(0)
    db.prepare(
      `INSERT INTO conflict_logs
        (conflict_id, entity_type, entity_id, field, local_device_id, remote_device_id, status, created_at, updated_at)
       VALUES ('c1', 'product', 'p1', 'price', 'dev_desktop_01', 'dev_mobile_01', 'unresolved', ?, ?)`,
    ).run(NOW, NOW)
    expect(buildSyncLog(db).unresolved_conflict_count).toBe(1)
  })
})
