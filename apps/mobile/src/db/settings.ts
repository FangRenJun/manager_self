import type { MobileDb } from './sqlite'

/** `app_settings` 读写：值与桌面一致，一律 JSON 文本落库（表上有 `json_valid` 约束）。 */
export async function readSetting<T>(db: MobileDb, key: string): Promise<T | null> {
  const rows = await db.query('SELECT value FROM app_settings WHERE key = ?', [key])
  const raw = rows[0]?.value
  if (typeof raw !== 'string') return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

export async function writeSetting(
  db: MobileDb,
  key: string,
  value: unknown,
  now = new Date().toISOString(),
): Promise<void> {
  await db.run(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [key, JSON.stringify(value), now],
  )
}

export async function deleteSetting(db: MobileDb, key: string): Promise<void> {
  await db.run('DELETE FROM app_settings WHERE key = ?', [key])
}

export function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}
