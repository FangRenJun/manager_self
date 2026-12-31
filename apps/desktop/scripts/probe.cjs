/* Phase 2A 环境自证：验证 Electron 主进程 Node 版本、node:sqlite 可用性、DDL 事务与 user_version 守卫。 */
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

function readSchema() {
  return readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
}

function main() {
  const result = {
    node_version: process.versions.node,
    electron_version: process.versions.electron,
    node_major_minor: process.versions.node.split('.').slice(0, 2).join('.'),
    sqlite_module: 'unknown',
    ddl_state: 'unknown',
    user_version: null,
    table_count: null,
    journal_mode: null,
    foreign_keys: null,
    restart_user_version: null,
  }

  let DatabaseSync
  try {
    ;({ DatabaseSync } = require('node:sqlite'))
    result.sqlite_module = 'available'
  } catch (error) {
    result.sqlite_module = `unavailable: ${error instanceof Error ? error.message : String(error)}`
    console.log(JSON.stringify(result, null, 2))
    process.exitCode = 1
    return
  }

  const dir = mkdtempSync(join(tmpdir(), 'allegro-probe-'))
  const dbPath = join(dir, 'allegro.sqlite')

  function applyDdl(db) {
    const current = Number(db.prepare('PRAGMA user_version').get().user_version ?? 0)
    if (current >= 1) return 'skipped'
    db.exec('BEGIN')
    try {
      db.exec(readSchema())
      db.exec('PRAGMA user_version = 1')
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return 'applied'
  }

  try {
    const db = new DatabaseSync(dbPath)
    db.exec('PRAGMA foreign_keys = ON')
    db.exec('PRAGMA journal_mode = WAL')

    result.ddl_state = applyDdl(db)
    result.user_version = Number(db.prepare('PRAGMA user_version').get().user_version ?? 0)
    result.table_count = Number(
      db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get().count,
    )
    result.journal_mode = db.prepare('PRAGMA journal_mode').get().journal_mode
    result.foreign_keys = Number(db.prepare('PRAGMA foreign_keys').get().foreign_keys)
    db.close()

    const reopened = new DatabaseSync(dbPath)
    result.restart_user_version = Number(reopened.prepare('PRAGMA user_version').get().user_version ?? 0)
    result.restart_ddl_state = applyDdl(reopened)
    reopened.close()

    result.file_created = existsSync(dbPath)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }

  console.log(JSON.stringify(result, null, 2))
  process.exit(0)
}

main()
