import { ulid } from '../db/ids'
import type { MobileDb } from '../db/sqlite'
import { logFieldChange } from './changeLog'

/** 档案操作错误：与模板仓储同构，带 `code`。 */
export class ProfileOpError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'ProfileOpError'
    this.code = code
  }
}

export type ProfileType = 'manufacturer' | 'responsible'

export interface ProfileInput {
  name: string
  address_line: string
  postal_city: string
  country: string
  email: string
  phone: string
}

export interface ProfileRecord extends ProfileInput {
  profile_id: string
  created_at: string
  updated_at: string
}

export interface SafetyInfoTemplate {
  template_id: string
  name: string
  category_scope: string | null
  content_pl: string
  requires_manual_confirm: boolean
  created_at: string
  updated_at: string
}

export interface SafetyInfoInput {
  name: string
  category_scope: string | null
  content_pl: string
  requires_manual_confirm: boolean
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

function normalize(input: ProfileInput): ProfileInput {
  if (input.name.trim().length === 0) throw new ProfileOpError('INPUT_INVALID', '档案名称不能为空')
  return {
    name: input.name.trim(),
    address_line: input.address_line ?? '',
    postal_city: input.postal_city ?? '',
    country: (input.country ?? '').trim() || 'PL',
    email: input.email ?? '',
    phone: input.phone ?? '',
  }
}

function mapProfileRow(row: Record<string, unknown>): ProfileRecord {
  return {
    profile_id: String(row.profile_id),
    name: String(row.name),
    address_line: String(row.address_line),
    postal_city: String(row.postal_city),
    country: String(row.country),
    email: String(row.email),
    phone: String(row.phone),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

export async function listProfiles(db: MobileDb, type: ProfileType): Promise<ProfileRecord[]> {
  const rows = await db.query(`SELECT * FROM ${TABLES[type]} ORDER BY name ASC`)
  return rows.map(mapProfileRow)
}

export async function getProfile(
  db: MobileDb,
  type: ProfileType,
  profileId: string,
): Promise<ProfileRecord | null> {
  const rows = await db.query(`SELECT * FROM ${TABLES[type]} WHERE profile_id = ?`, [profileId])
  const row = rows[0]
  return row ? mapProfileRow(row) : null
}

export async function createProfile(
  db: MobileDb,
  type: ProfileType,
  input: ProfileInput,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<ProfileRecord> {
  const value = normalize(input)
  const profileId = `${type === 'manufacturer' ? 'mp' : 'rp'}_${ulid().toLowerCase()}`

  await db.transaction(async () => {
    await db.run(
      `INSERT INTO ${TABLES[type]} (profile_id, name, address_line, postal_city, country, email, phone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        profileId,
        value.name,
        value.address_line,
        value.postal_city,
        value.country,
        value.email,
        value.phone,
        now,
        now,
      ],
    )
    await logFieldChange(db, {
      entity_type: ENTITY_TYPES[type],
      entity_id: profileId,
      field: '__entity__',
      action: 'create',
      old_value: null,
      new_value: { name: value.name },
      device_id: deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })

  return { profile_id: profileId, ...value, created_at: now, updated_at: now }
}

export async function updateProfile(
  db: MobileDb,
  type: ProfileType,
  profileId: string,
  patch: Partial<ProfileInput>,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<ProfileRecord> {
  const current = await getProfile(db, type, profileId)
  if (!current) throw new ProfileOpError('ENTITY_NOT_FOUND', `档案不存在：${profileId}`)

  const next = normalize({ ...current, ...patch })
  const changes = PROFILE_FIELDS.filter((field) => current[field] !== next[field]).map((field) => ({
    field,
    oldValue: current[field],
    newValue: next[field],
  }))

  await db.transaction(async () => {
    await db.run(
      `UPDATE ${TABLES[type]} SET name = ?, address_line = ?, postal_city = ?, country = ?, email = ?, phone = ?, updated_at = ?
       WHERE profile_id = ?`,
      [next.name, next.address_line, next.postal_city, next.country, next.email, next.phone, now, profileId],
    )
    for (const change of changes) {
      await logFieldChange(db, {
        entity_type: ENTITY_TYPES[type],
        entity_id: profileId,
        field: change.field,
        action: 'update',
        old_value: change.oldValue,
        new_value: change.newValue,
        device_id: deviceId,
        source: 'mobile',
        changed_at: now,
      })
    }
  })

  return { ...current, ...next, updated_at: now }
}

/** 被商品或模板引用时拒绝删除，报 `PROFILE_IN_USE`（桌面 `profileWriteService` 同口径）。 */
export async function deleteProfile(
  db: MobileDb,
  type: ProfileType,
  profileId: string,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<void> {
  const current = await getProfile(db, type, profileId)
  if (!current) throw new ProfileOpError('ENTITY_NOT_FOUND', `档案不存在：${profileId}`)
  const column = type === 'manufacturer' ? 'manufacturer_profile_id' : 'responsible_person_profile_id'
  const usedByProduct = await db.query(`SELECT 1 AS hit FROM products WHERE ${column} = ? LIMIT 1`, [profileId])
  const usedByTemplate = await db.query(
    `SELECT 1 AS hit FROM product_templates WHERE ${column} = ? LIMIT 1`,
    [profileId],
  )
  if (usedByProduct.length > 0 || usedByTemplate.length > 0) {
    throw new ProfileOpError('PROFILE_IN_USE', '档案仍被商品或模板引用，无法删除')
  }

  await db.transaction(async () => {
    await db.run(`DELETE FROM ${TABLES[type]} WHERE profile_id = ?`, [profileId])
    await logFieldChange(db, {
      entity_type: ENTITY_TYPES[type],
      entity_id: profileId,
      field: '__entity__',
      action: 'delete',
      old_value: { name: current.name },
      new_value: null,
      device_id: deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
}

/* ------------------------- 安全信息模板 ------------------------- */

function mapSafetyRow(row: Record<string, unknown>): SafetyInfoTemplate {
  return {
    template_id: String(row.template_id),
    name: String(row.name),
    category_scope: (row.category_scope as string | null) ?? null,
    content_pl: String(row.content_pl),
    requires_manual_confirm: Number(row.requires_manual_confirm) === 1,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

function normalizeSafety(input: SafetyInfoInput): SafetyInfoInput {
  if (input.name.trim().length === 0) throw new ProfileOpError('INPUT_INVALID', '安全信息模板名称不能为空')
  if (input.content_pl.trim().length === 0) throw new ProfileOpError('INPUT_INVALID', '安全信息内容不能为空')
  return {
    name: input.name.trim(),
    category_scope: input.category_scope?.trim() ? input.category_scope.trim() : null,
    content_pl: input.content_pl,
    // 仅存储标记：不影响商品 `safety_info_confirmed`（仍必须人工确认）
    requires_manual_confirm: input.requires_manual_confirm,
  }
}

export async function listSafetyTemplatesFull(db: MobileDb): Promise<SafetyInfoTemplate[]> {
  const rows = await db.query('SELECT * FROM safety_info_templates ORDER BY name ASC')
  return rows.map(mapSafetyRow)
}

export async function getSafetyTemplate(
  db: MobileDb,
  templateId: string,
): Promise<SafetyInfoTemplate | null> {
  const rows = await db.query('SELECT * FROM safety_info_templates WHERE template_id = ?', [templateId])
  const row = rows[0]
  return row ? mapSafetyRow(row) : null
}

export async function createSafetyTemplate(
  db: MobileDb,
  input: SafetyInfoInput,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<SafetyInfoTemplate> {
  const value = normalizeSafety(input)
  const templateId = `sit_${ulid().toLowerCase()}`

  await db.transaction(async () => {
    await db.run(
      `INSERT INTO safety_info_templates (template_id, name, category_scope, content_pl, requires_manual_confirm, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        templateId,
        value.name,
        value.category_scope,
        value.content_pl,
        value.requires_manual_confirm ? 1 : 0,
        now,
        now,
      ],
    )
    await logFieldChange(db, {
      entity_type: 'safety_info_template',
      entity_id: templateId,
      field: '__entity__',
      action: 'create',
      old_value: null,
      new_value: { name: value.name },
      device_id: deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })

  return { template_id: templateId, ...value, created_at: now, updated_at: now }
}

export async function updateSafetyTemplate(
  db: MobileDb,
  templateId: string,
  patch: Partial<SafetyInfoInput>,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<SafetyInfoTemplate> {
  const current = await getSafetyTemplate(db, templateId)
  if (!current) throw new ProfileOpError('ENTITY_NOT_FOUND', `安全信息模板不存在：${templateId}`)

  const next = normalizeSafety({
    name: patch.name ?? current.name,
    category_scope: patch.category_scope === undefined ? current.category_scope : patch.category_scope,
    content_pl: patch.content_pl ?? current.content_pl,
    requires_manual_confirm: patch.requires_manual_confirm ?? current.requires_manual_confirm,
  })

  const changes: Array<{ field: string; oldValue: unknown; newValue: unknown }> = []
  for (const field of ['name', 'category_scope', 'content_pl', 'requires_manual_confirm'] as const) {
    if (JSON.stringify(current[field]) !== JSON.stringify(next[field])) {
      changes.push({ field, oldValue: current[field], newValue: next[field] })
    }
  }

  await db.transaction(async () => {
    await db.run(
      `UPDATE safety_info_templates SET name = ?, category_scope = ?, content_pl = ?, requires_manual_confirm = ?, updated_at = ?
       WHERE template_id = ?`,
      [next.name, next.category_scope, next.content_pl, next.requires_manual_confirm ? 1 : 0, now, templateId],
    )
    for (const change of changes) {
      await logFieldChange(db, {
        entity_type: 'safety_info_template',
        entity_id: templateId,
        field: change.field,
        action: 'update',
        old_value: change.oldValue,
        new_value: change.newValue,
        device_id: deviceId,
        source: 'mobile',
        changed_at: now,
      })
    }
  })

  return { ...current, ...next, updated_at: now }
}

/** 被商品模板引用时拒绝删除。 */
export async function deleteSafetyTemplate(
  db: MobileDb,
  templateId: string,
  deviceId: string,
  now = new Date().toISOString(),
): Promise<void> {
  const current = await getSafetyTemplate(db, templateId)
  if (!current) throw new ProfileOpError('ENTITY_NOT_FOUND', `安全信息模板不存在：${templateId}`)
  const used = await db.query(
    'SELECT 1 AS hit FROM product_templates WHERE safety_info_template_id = ? LIMIT 1',
    [templateId],
  )
  if (used.length > 0) {
    throw new ProfileOpError('PROFILE_IN_USE', '安全信息模板仍被商品模板引用，无法删除')
  }

  await db.transaction(async () => {
    await db.run('DELETE FROM safety_info_templates WHERE template_id = ?', [templateId])
    await logFieldChange(db, {
      entity_type: 'safety_info_template',
      entity_id: templateId,
      field: '__entity__',
      action: 'delete',
      old_value: { name: current.name },
      new_value: null,
      device_id: deviceId,
      source: 'mobile',
      changed_at: now,
    })
  })
}
