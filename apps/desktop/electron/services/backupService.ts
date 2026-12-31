import { copyFileSync, existsSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { openDatabase } from '../db/connection'
import type { DatabaseHandle } from '../db/connection'
import { ServiceError } from './errors'

/** 备份文件必须包含的全部业务表（与 packages/core/src/db/schema.sql 逐一对应，冻结于 user_version=3）。 */
const REQUIRED_TABLES = [
  'app_settings',
  'assets',
  'category_param_defs',
  'change_log_peer_state',
  'change_logs',
  'code_counters',
  'conflict_logs',
  'entity_field_snapshots',
  'export_jobs',
  'import_mappings',
  'manufacturer_profiles',
  'product_templates',
  'products',
  'responsible_person_profiles',
  'safety_info_templates',
  'sync_state',
]

/** 与 electron/db/ddl.ts 的 SCHEMA_VERSION 保持一致（user_version=3 已冻结）。 */
const EXPECTED_USER_VERSION = 3

export interface BackupTableStat {
  name: string
  rows: number
}

export interface BackupSummary {
  file_path: string
  file_size: number
  user_version: number
  tables: BackupTableStat[]
}

export interface RestoreBackupResult {
  handle: DatabaseHandle
  restored: BackupSummary
  safe_copy_path: string
}

function fail(message: string): never {
  throw new ServiceError('BACKUP_INVALID', message)
}

function stamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  )
}

/** 备份文件默认名：allegro_backup_YYYYMMDD_HHmmss.sqlite。 */
export function backupFileName(date = new Date()): string {
  return `allegro_backup_${stamp(date)}.sqlite`
}

/** 恢复前自动保存的安全副本文件名。 */
function preRestoreFileName(date = new Date()): string {
  return `allegro_pre_restore_${stamp(date)}.sqlite`
}

/**
 * 把副本从 WAL 转回 DELETE 日志模式并清掉残留的 -wal/-shm 伴随文件，
 * 保证备份是自包含单文件，后续只读校验不会因为缺少 WAL 而失败。
 */
function normalizeBackupFile(path: string): void {
  rmSync(`${path}-wal`, { force: true })
  rmSync(`${path}-shm`, { force: true })
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA journal_mode = DELETE')
  } finally {
    db.close()
  }
}

/** 只读校验一个备份文件：存在性、完整性、schema 版本、关键表清点与逐表行数。 */
export function verifyBackupFile(filePath: string): BackupSummary {
  if (!filePath || !filePath.trim()) fail('未指定备份文件路径')
  if (!existsSync(filePath)) fail(`备份文件不存在：${basename(filePath)}`)

  let db: DatabaseSync
  try {
    db = new DatabaseSync(filePath, { readOnly: true })
  } catch (error) {
    fail(`备份文件无法打开：${error instanceof Error ? error.message : String(error)}`)
  }

  try {
    const checkRows = db.prepare('PRAGMA integrity_check').all() as Array<Record<string, unknown>>
    const verdict = String(Object.values(checkRows[0] ?? {})[0] ?? 'unknown')
    if (verdict !== 'ok') fail(`备份文件完整性校验失败：${verdict}`)

    const versionRow = db.prepare('PRAGMA user_version').get() as { user_version?: number }
    const userVersion = Number(versionRow.user_version ?? 0)
    if (userVersion !== EXPECTED_USER_VERSION) {
      fail(`备份文件 schema 版本不匹配：${userVersion}（程序要求 ${EXPECTED_USER_VERSION}）`)
    }

    const names = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as Array<{ name: string }>
    ).map((row) => row.name)
    for (const table of REQUIRED_TABLES) {
      if (!names.includes(table)) fail(`备份文件缺少关键表：${table}`)
    }

    const tables: BackupTableStat[] = names.map((name) => {
      const row = db.prepare(`SELECT COUNT(*) AS rows FROM "${name}"`).get() as { rows?: number }
      return { name, rows: Number(row.rows ?? 0) }
    })
    return {
      file_path: filePath,
      file_size: statSync(filePath).size,
      user_version: userVersion,
      tables,
    }
  } catch (error) {
    if (error instanceof ServiceError) throw error
    fail(`备份文件无法读取：${error instanceof Error ? error.message : String(error)}`)
  } finally {
    db.close()
  }
}

/** 先把当前库检查点落盘，再整库复制为目标文件，返回校验摘要；校验不过直接抛错。 */
export function createBackup(handle: DatabaseHandle, filePath: string): BackupSummary {
  if (!filePath || !filePath.trim()) fail('未指定备份保存路径')
  handle.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  copyFileSync(handle.path, filePath)
  normalizeBackupFile(filePath)
  return verifyBackupFile(filePath)
}

/**
 * 用备份文件覆盖当前数据库：
 * verify → 当前库 checkpoint 并关闭 → 保存安全副本 → 覆盖主库文件 → 重开连接。
 * 校验不通过时不做任何破坏性操作。open 参数仅供测试注入重开方式。
 */
export function restoreBackup(
  current: DatabaseHandle,
  filePath: string,
  open: (path: string) => DatabaseHandle = openDatabase,
): RestoreBackupResult {
  const restored = verifyBackupFile(filePath)

  const safeCopyPath = join(dirname(current.path), preRestoreFileName())
  current.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  current.db.close()
  copyFileSync(current.path, safeCopyPath)
  normalizeBackupFile(safeCopyPath)

  copyFileSync(filePath, current.path)
  rmSync(`${current.path}-wal`, { force: true })
  rmSync(`${current.path}-shm`, { force: true })

  const handle = open(current.path)
  return { handle, restored, safe_copy_path: safeCopyPath }
}
