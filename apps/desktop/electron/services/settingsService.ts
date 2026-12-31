import type { DatabaseSync } from 'node:sqlite'

/** `app_settings` 统一读写：值一律以 JSON 文本落库（表上有 `json_valid` 约束）。 */
export function readSetting<T>(db: DatabaseSync, key: string): T | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  if (!row) return null
  try {
    return JSON.parse(row.value) as T
  } catch {
    return null
  }
}

export function writeSetting(db: DatabaseSync, key: string, value: unknown, now = new Date().toISOString()): void {
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, JSON.stringify(value), now)
}

export function deleteSetting(db: DatabaseSync, key: string): void {
  db.prepare('DELETE FROM app_settings WHERE key = ?').run(key)
}
