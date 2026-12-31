import type { DatabaseSync } from 'node:sqlite'

import { ServiceError } from './errors'
import { logFieldChange } from './logService'
import type { ProfileRecord } from './types'

export type ProfileType = 'manufacturer' | 'responsible'

export interface ProfileInput {
  name: string
  address_line: string
  postal_city: string
  country: string
  email: string
  phone: string
}

const TABLES: Record<ProfileType, string> = {
  manufacturer: 'manufacturer_profiles',
  responsible: 'responsible_person_profiles',
}

const ENTITY_TYPES: Record<ProfileType, 'manufacturer_profile' | 'responsible_person_profile'> = {
  manufacturer: 'manufacturer_profile',
  responsible: 'responsible_person_profile',
}

const PROFILE_FIELDS: Array<keyof ProfileInput> = [
  'name',
  'address_line',
  'postal_city',
  'country',
  'email',
  'phone',
]

function normalize(type: ProfileType, input: ProfileInput): ProfileInput {
  if (input.name.trim().length === 0) throw new ServiceError('INPUT_INVALID', '档案名称不能为空')
  return {
    name: input.name.trim(),
    address_line: input.address_line ?? '',
    postal_city: input.postal_city ?? '',
    country: (input.country ?? '').trim() || 'PL',
    email: input.email ?? '',
    phone: input.phone ?? '',
  }
}

export function createProfile(
  db: DatabaseSync,
  type: ProfileType,
  input: ProfileInput,
  deviceId: string,
): ProfileRecord {
  const value = normalize(type, input)
  const now = new Date().toISOString()
  const profileId = `${type === 'manufacturer' ? 'mp' : 'rp'}_${Date.now().toString(36)}${Math.random()
    .toString(36)
    .slice(2, 8)}`

  db.exec('BEGIN')
  try {
    db.prepare(
      `INSERT INTO ${TABLES[type]} (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      profileId,
      value.name,
      value.address_line,
      value.postal_city,
      value.country,
      value.email,
      value.phone,
      now,
      now,
    )
    logFieldChange(db, {
      entity_type: ENTITY_TYPES[type],
      entity_id: profileId,
      field: '__entity__',
      action: 'create',
      old_value: null,
      new_value: { name: value.name },
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  return { profile_id: profileId, ...value, created_at: now, updated_at: now }
}

function readProfileRow(db: DatabaseSync, type: ProfileType, profileId: string): Record<string, unknown> {
  const row = db.prepare(`SELECT * FROM ${TABLES[type]} WHERE profile_id = ?`).get(profileId) as
    | Record<string, unknown>
    | undefined
  if (!row) throw new ServiceError('ENTITY_NOT_FOUND', `档案不存在：${profileId}`)
  return row
}

export function updateProfile(
  db: DatabaseSync,
  type: ProfileType,
  profileId: string,
  patch: Partial<ProfileInput>,
  deviceId: string,
): ProfileRecord {
  const row = readProfileRow(db, type, profileId)
  const current: ProfileInput = {
    name: String(row.name),
    address_line: String(row.address_line),
    postal_city: String(row.postal_city),
    country: String(row.country),
    email: String(row.email),
    phone: String(row.phone),
  }
  const next = normalize(type, { ...current, ...patch })
  const now = new Date().toISOString()

  const changes = PROFILE_FIELDS.filter((field) => current[field] !== next[field]).map((field) => ({
    field,
    oldValue: current[field],
    newValue: next[field],
  }))

  db.exec('BEGIN')
  try {
    db.prepare(
      `UPDATE ${TABLES[type]} SET name = ?, address_line = ?, postal_city = ?, country = ?, email = ?, phone = ?, updated_at = ?
       WHERE profile_id = ?`,
    ).run(next.name, next.address_line, next.postal_city, next.country, next.email, next.phone, now, profileId)
    for (const change of changes) {
      logFieldChange(db, {
        entity_type: ENTITY_TYPES[type],
        entity_id: profileId,
        field: change.field,
        action: 'update',
        old_value: change.oldValue,
        new_value: change.newValue,
        device_id: deviceId,
        source: 'desktop',
        changed_at: now,
      })
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  return {
    profile_id: profileId,
    ...next,
    created_at: String(row.created_at),
    updated_at: now,
  }
}

/** 被商品或模板引用时拒绝删除，报 `PROFILE_IN_USE`。 */
export function deleteProfile(db: DatabaseSync, type: ProfileType, profileId: string, deviceId: string): void {
  const row = readProfileRow(db, type, profileId)
  const column = type === 'manufacturer' ? 'manufacturer_profile_id' : 'responsible_person_profile_id'
  const usedByProduct = db.prepare(`SELECT 1 AS hit FROM products WHERE ${column} = ? LIMIT 1`).get(profileId)
  const usedByTemplate = db.prepare(`SELECT 1 AS hit FROM product_templates WHERE ${column} = ? LIMIT 1`).get(profileId)
  if (usedByProduct || usedByTemplate) {
    throw new ServiceError('PROFILE_IN_USE', '档案仍被商品或模板引用，无法删除')
  }

  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare(`DELETE FROM ${TABLES[type]} WHERE profile_id = ?`).run(profileId)
    logFieldChange(db, {
      entity_type: ENTITY_TYPES[type],
      entity_id: profileId,
      field: '__entity__',
      action: 'delete',
      old_value: { name: String(row.name) },
      new_value: null,
      device_id: deviceId,
      source: 'desktop',
      changed_at: now,
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
