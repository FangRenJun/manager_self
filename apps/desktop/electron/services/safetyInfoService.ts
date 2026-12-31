import type { DatabaseSync } from 'node:sqlite'

import { ServiceError } from './errors'
import { logFieldChange } from './logService'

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

function mapRow(row: Record<string, unknown>): SafetyInfoTemplate {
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

export function listSafetyInfoTemplates(db: DatabaseSync): SafetyInfoTemplate[] {
  const rows = db.prepare('SELECT * FROM safety_info_templates ORDER BY name ASC').all() as Array<
    Record<string, unknown>
  >
  return rows.map(mapRow)
}

export function getSafetyInfoTemplate(db: DatabaseSync, templateId: string): SafetyInfoTemplate | null {
  const row = db.prepare('SELECT * FROM safety_info_templates WHERE template_id = ?').get(templateId) as
    | Record<string, unknown>
    | undefined
  return row ? mapRow(row) : null
}

function normalize(input: SafetyInfoInput): SafetyInfoInput {
  if (input.name.trim().length === 0) throw new ServiceError('INPUT_INVALID', '安全信息模板名称不能为空')
  if (input.content_pl.trim().length === 0) throw new ServiceError('INPUT_INVALID', '安全信息内容不能为空')
  return {
    name: input.name.trim(),
    category_scope: input.category_scope?.trim() ? input.category_scope.trim() : null,
    content_pl: input.content_pl,
    // 仅存储标记：不影响商品 `safety_info_confirmed`（仍必须人工确认）
    requires_manual_confirm: input.requires_manual_confirm,
  }
}

export function createSafetyInfoTemplate(
  db: DatabaseSync,
  input: SafetyInfoInput,
  deviceId: string,
): SafetyInfoTemplate {
  const value = normalize(input)
  const now = new Date().toISOString()
  const templateId = `sit_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

  db.exec('BEGIN')
  try {
    db.prepare(
      `INSERT INTO safety_info_templates (template_id, name, category_scope, content_pl, requires_manual_confirm, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(templateId, value.name, value.category_scope, value.content_pl, value.requires_manual_confirm ? 1 : 0, now, now)
    logFieldChange(db, {
      entity_type: 'safety_info_template',
      entity_id: templateId,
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

  return {
    template_id: templateId,
    ...value,
    created_at: now,
    updated_at: now,
  }
}

export function updateSafetyInfoTemplate(
  db: DatabaseSync,
  templateId: string,
  patch: Partial<SafetyInfoInput>,
  deviceId: string,
): SafetyInfoTemplate {
  const current = getSafetyInfoTemplate(db, templateId)
  if (!current) throw new ServiceError('ENTITY_NOT_FOUND', `安全信息模板不存在：${templateId}`)

  const next = normalize({
    name: patch.name ?? current.name,
    category_scope: patch.category_scope === undefined ? current.category_scope : patch.category_scope,
    content_pl: patch.content_pl ?? current.content_pl,
    requires_manual_confirm: patch.requires_manual_confirm ?? current.requires_manual_confirm,
  })
  const now = new Date().toISOString()

  const changes: Array<{ field: string; oldValue: unknown; newValue: unknown }> = []
  for (const field of ['name', 'category_scope', 'content_pl', 'requires_manual_confirm'] as const) {
    if (JSON.stringify(current[field]) !== JSON.stringify(next[field])) {
      changes.push({ field, oldValue: current[field], newValue: next[field] })
    }
  }

  db.exec('BEGIN')
  try {
    db.prepare(
      `UPDATE safety_info_templates SET name = ?, category_scope = ?, content_pl = ?, requires_manual_confirm = ?, updated_at = ?
       WHERE template_id = ?`,
    ).run(next.name, next.category_scope, next.content_pl, next.requires_manual_confirm ? 1 : 0, now, templateId)
    for (const change of changes) {
      logFieldChange(db, {
        entity_type: 'safety_info_template',
        entity_id: templateId,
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

  return { ...current, ...next, updated_at: now }
}

export function deleteSafetyInfoTemplate(db: DatabaseSync, templateId: string, deviceId: string): void {
  const current = getSafetyInfoTemplate(db, templateId)
  if (!current) throw new ServiceError('ENTITY_NOT_FOUND', `安全信息模板不存在：${templateId}`)
  const used = db.prepare('SELECT 1 AS hit FROM product_templates WHERE safety_info_template_id = ? LIMIT 1').get(templateId)
  if (used) throw new ServiceError('PROFILE_IN_USE', '安全信息模板仍被商品模板引用，无法删除')

  const now = new Date().toISOString()
  db.exec('BEGIN')
  try {
    db.prepare('DELETE FROM safety_info_templates WHERE template_id = ?').run(templateId)
    logFieldChange(db, {
      entity_type: 'safety_info_template',
      entity_id: templateId,
      field: '__entity__',
      action: 'delete',
      old_value: { name: current.name },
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
