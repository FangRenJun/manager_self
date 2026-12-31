import type { DatabaseHandle } from '../db/connection'
import { countTables, readUserVersion } from '../db/ddl'
import { readPragma } from '../db/connection'

export interface AppInfo {
  app_version: string
  node_version: string
  electron_version: string
  chrome_version: string
  sqlite_ok: boolean
  db_path: string
  table_count: number
  schema_version: number
  journal_mode: string
  foreign_keys: number
}

export function buildAppInfo(app: {
  getVersion: () => string
  getPath: (name: 'userData') => string
}, handle: DatabaseHandle): AppInfo {
  return {
    app_version: app.getVersion(),
    node_version: process.versions.node,
    electron_version: process.versions.electron,
    chrome_version: process.versions.chrome,
    sqlite_ok: true,
    db_path: handle.path,
    table_count: countTables(handle.db),
    schema_version: readUserVersion(handle.db),
    journal_mode: String(readPragma(handle.db, 'journal_mode')),
    foreign_keys: Number(readPragma(handle.db, 'foreign_keys')),
  }
}
