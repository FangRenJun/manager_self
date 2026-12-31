import type { DatabaseSync } from 'node:sqlite'

import type { ProfileRecord } from './types'

export type ProfileType = 'manufacturer' | 'responsible'

export function listProfiles(db: DatabaseSync, type: ProfileType): ProfileRecord[] {
  const table = type === 'manufacturer' ? 'manufacturer_profiles' : 'responsible_person_profiles'
  const rows = db.prepare(`SELECT * FROM ${table} ORDER BY name ASC`).all() as Array<Record<string, unknown>>
  return rows.map((row) => ({
    profile_id: String(row.profile_id),
    name: String(row.name),
    address_line: String(row.address_line),
    postal_city: String(row.postal_city),
    country: String(row.country),
    email: String(row.email),
    phone: String(row.phone),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }))
}
