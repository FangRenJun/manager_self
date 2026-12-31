import { DatabaseSync } from 'node:sqlite'

export interface DatabaseHandle {
  db: DatabaseSync
  path: string
}

export function openDatabase(path: string): DatabaseHandle {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA journal_mode = WAL')
  return { db, path }
}

export function readPragma(db: DatabaseSync, pragma: 'user_version' | 'foreign_keys' | 'journal_mode'): number | string {
  const row = db.prepare(`PRAGMA ${pragma}`).get() as Record<string, number | string>
  const value = Object.values(row)[0]
  return value ?? ''
}
