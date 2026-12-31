import type { DatabaseSync } from 'node:sqlite'

import type { ProductTemplate } from '@allegro/core'

export function listTemplates(db: DatabaseSync): ProductTemplate[] {
  const rows = db
    .prepare('SELECT * FROM product_templates ORDER BY template_type ASC, priority DESC, created_at ASC')
    .all() as Array<Record<string, unknown>>

  return rows.map(mapTemplateRow)
}

export function getTemplate(db: DatabaseSync, templateId: string): ProductTemplate | null {
  const row = db.prepare('SELECT * FROM product_templates WHERE template_id = ?').get(templateId) as
    | Record<string, unknown>
    | undefined
  return row ? mapTemplateRow(row) : null
}

function mapTemplateRow(row: Record<string, unknown>): ProductTemplate {
  return {
    template_id: String(row.template_id),
    name: String(row.name),
    template_type: row.template_type as ProductTemplate['template_type'],
    priority: Number(row.priority),
    match_rules: parseJson(row.match_rules) as ProductTemplate['match_rules'],
    defaults: parseJson(row.defaults) as ProductTemplate['defaults'],
    category_defaults: parseJson(row.category_defaults) as ProductTemplate['category_defaults'],
    field_policies: parseJson(row.field_policies) as ProductTemplate['field_policies'],
    manufacturer_profile_id: (row.manufacturer_profile_id as string | null) ?? null,
    responsible_person_profile_id: (row.responsible_person_profile_id as string | null) ?? null,
    safety_info_template_id: (row.safety_info_template_id as string | null) ?? null,
    version: Number(row.version),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return {}
  try {
    return JSON.parse(value)
  } catch {
    return {}
  }
}
