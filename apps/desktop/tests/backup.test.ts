import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, describe, expect, it } from 'vitest'

import { openDatabase } from '../electron/db/connection'
import type { DatabaseHandle } from '../electron/db/connection'
import { ServiceError } from '../electron/services/errors'
import {
  backupFileName,
  createBackup,
  restoreBackup,
  verifyBackupFile,
} from '../electron/services/backupService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
const dirs: string[] = []
const handles: DatabaseHandle[] = []

afterAll(() => {
  for (const handle of handles) {
    try {
      handle.db.close()
    } catch {
      // restoreBackup 已关闭的旧句柄忽略
    }
  }
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

function createHandle(): DatabaseHandle {
  const dir = mkdtempSync(join(tmpdir(), 'allegro-backup-'))
  dirs.push(dir)
  const handle = openDatabase(join(dir, 'allegro.sqlite'))
  handles.push(handle)
  handle.db.exec('BEGIN')
  handle.db.exec(schemaSql)
  handle.db.exec('COMMIT')
  handle.db.exec('PRAGMA user_version = 3')
  return handle
}

function seedChanges(db: DatabaseSync, count: number, start = 1): void {
  for (let i = start; i < start + count; i += 1) {
    db.prepare(
      `INSERT INTO change_logs
        (change_id, device_id, entity_type, entity_id, field, action, old_value, new_value, source, changed_at)
       VALUES (?, 'dev_desktop_01', 'product', 'p1', 'price', 'update', ?, ?, 'desktop', ?)`,
    ).run(`dev_desktop_01:${i}`, JSON.stringify(100 + i), JSON.stringify(200 + i), NOW)
  }
}

function seedSyncTables(db: DatabaseSync): void {
  db.prepare(
    `INSERT INTO sync_state
      (peer_device_id, peer_name, last_sent_seq, last_received_seq, last_sync_at, sync_status, updated_at)
     VALUES ('dev_mobile_01', 'Phone B', 2, 5, ?, 'success', ?)`,
  ).run(NOW, NOW)
  db.prepare(
    `INSERT INTO conflict_logs
      (conflict_id, entity_type, entity_id, field, local_device_id, remote_device_id, status, created_at, updated_at)
     VALUES ('c1', 'product', 'p1', 'price', 'dev_desktop_01', 'dev_mobile_01', 'unresolved', ?, ?)`,
  ).run(NOW, NOW)
  db.prepare(
    `INSERT INTO change_log_peer_state (change_id, peer_device_id, synced, updated_at)
     VALUES ('dev_desktop_01:1', 'dev_mobile_01', 1, ?)`,
  ).run(NOW)
}

function expectBackupInvalid(fn: () => unknown, messagePart: string): void {
  let caught: unknown = null
  try {
    fn()
  } catch (error) {
    caught = error
  }
  expect(caught, `应抛 BACKUP_INVALID：${messagePart}`).toBeInstanceOf(ServiceError)
  expect((caught as ServiceError).code).toBe('BACKUP_INVALID')
  expect((caught as ServiceError).message).toContain(messagePart)
}

describe('备份与恢复服务', () => {
  it('T218 备份整库自包含，三张关键表行数与字段值不丢', () => {
    const handle = createHandle()
    seedChanges(handle.db, 5)
    seedSyncTables(handle.db)
    const file = join(dirname(handle.path), 'snap.sqlite')

    const summary = createBackup(handle, file)

    expect(existsSync(file)).toBe(true)
    expect(existsSync(`${file}-wal`)).toBe(false)
    expect(summary.user_version).toBe(3)
    expect(summary.tables.length).toBe(16)
    const rows = (name: string) => summary.tables.find((table) => table.name === name)?.rows
    expect(rows('change_logs')).toBe(5)
    expect(rows('conflict_logs')).toBe(1)
    expect(rows('change_log_peer_state')).toBe(1)
    expect(rows('sync_state')).toBe(1)

    const db = new DatabaseSync(file, { readOnly: true })
    const log = db
      .prepare('SELECT change_id, field, old_value, new_value FROM change_logs ORDER BY seq LIMIT 1')
      .get() as Record<string, string>
    expect(log.change_id).toBe('dev_desktop_01:1')
    expect(log.old_value).toBe('101')
    expect(log.new_value).toBe('201')
    const peer = db.prepare('SELECT * FROM sync_state').get() as Record<string, unknown>
    expect(peer.peer_name).toBe('Phone B')
    expect(Number(peer.last_received_seq)).toBe(5)
    db.close()

    expect(backupFileName(new Date(2026, 0, 2, 10, 0, 0))).toBe('allegro_backup_20260102_100000.sqlite')
  })

  it('T219 校验拒绝空路径、不存在、垃圾文件、缺表与版本不符', () => {
    const handle = createHandle()
    expectBackupInvalid(() => verifyBackupFile(''), '未指定备份文件路径')
    expectBackupInvalid(
      () => verifyBackupFile(join(dirname(handle.path), 'nope.sqlite')),
      '备份文件不存在',
    )

    const dir = mkdtempSync(join(tmpdir(), 'allegro-backup-bad-'))
    dirs.push(dir)

    const garbage = join(dir, 'garbage.sqlite')
    writeFileSync(garbage, 'X'.repeat(4096))
    expectBackupInvalid(() => verifyBackupFile(garbage), '备份文件无法')

    const partial = join(dir, 'partial.sqlite')
    const pdb = new DatabaseSync(partial)
    pdb.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)')
    pdb.exec('PRAGMA user_version = 3')
    pdb.close()
    expectBackupInvalid(() => verifyBackupFile(partial), '缺少关键表：assets')

    const old = join(dir, 'v2.sqlite')
    const odb = new DatabaseSync(old)
    odb.exec('BEGIN')
    odb.exec(schemaSql)
    odb.exec('COMMIT')
    odb.exec('PRAGMA user_version = 2')
    odb.close()
    expectBackupInvalid(() => verifyBackupFile(old), 'schema 版本不匹配')
  })

  it('T220 恢复往返：主库回到快照状态，安全副本保留覆盖前数据', () => {
    const handle = createHandle()
    seedChanges(handle.db, 3)
    seedSyncTables(handle.db)
    const file = join(dirname(handle.path), 'snap2.sqlite')
    createBackup(handle, file)
    seedChanges(handle.db, 1, 4)

    const result = restoreBackup(handle, file)
    handles.push(result.handle)

    const rows = result.handle.db
      .prepare('SELECT change_id FROM change_logs ORDER BY seq')
      .all() as Array<{ change_id: string }>
    expect(rows.map((row) => row.change_id)).toEqual([
      'dev_desktop_01:1',
      'dev_desktop_01:2',
      'dev_desktop_01:3',
    ])
    expect(result.restored.user_version).toBe(3)

    expect(existsSync(result.safe_copy_path)).toBe(true)
    const safe = new DatabaseSync(result.safe_copy_path, { readOnly: true })
    const safeCount = Number(
      (safe.prepare('SELECT COUNT(*) AS n FROM change_logs').get() as { n: number }).n,
    )
    expect(safeCount).toBe(4)
    safe.close()

    seedChanges(result.handle.db, 1, 9)
    const after = Number(
      (result.handle.db.prepare('SELECT COUNT(*) AS n FROM change_logs').get() as { n: number }).n,
    )
    expect(after).toBe(4)
  })
})
