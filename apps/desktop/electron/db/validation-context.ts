import type { DatabaseSync } from 'node:sqlite'

import type { CategoryParamDef, ExportValidationContext, TemplateValidationContext } from '@allegro/core'

/** `category_param_defs` 按 `category_id` 分组，模板校验与导出校验共用同一份读取逻辑。 */
export function loadDefsByCategory(db: DatabaseSync): Record<string, CategoryParamDef[]> {
  const byCategory: Record<string, CategoryParamDef[]> = {}
  const rows = db
    .prepare('SELECT * FROM category_param_defs ORDER BY category_id, sort_order')
    .all() as Array<Record<string, unknown>>

  for (const row of rows) {
    const categoryId = String(row.category_id)
    const def: CategoryParamDef = {
      param_id: String(row.param_id),
      category_id: categoryId,
      label_pl: String(row.label_pl),
      label_zh: (row.label_zh as string | null) ?? null,
      value_type: row.value_type as CategoryParamDef['value_type'],
      required: Number(row.required) === 1,
      allowed_values: row.allowed_values === null ? null : (JSON.parse(String(row.allowed_values)) as string[]),
      sort_order: Number(row.sort_order),
    }
    ;(byCategory[categoryId] ??= []).push(def)
  }
  return byCategory
}

/** 制造商 / 负责人档案共用同一张 ID 空间（任一表命中即视为存在）。 */
export function profileExists(db: DatabaseSync, id: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 AS hit FROM manufacturer_profiles WHERE profile_id = ?').get(id) ??
      db.prepare('SELECT 1 AS hit FROM responsible_person_profiles WHERE profile_id = ?').get(id),
  )
}

export function buildTemplateValidationContext(db: DatabaseSync): TemplateValidationContext {
  return {
    profileExists: (id) => profileExists(db, id),
    safetyInfoTemplateExists: (id) =>
      Boolean(db.prepare('SELECT 1 AS hit FROM safety_info_templates WHERE template_id = ?').get(id)),
    categoryExists: (id) =>
      Boolean(
        db.prepare('SELECT 1 AS hit FROM category_param_defs WHERE category_id = ?').get(id) ??
          db.prepare('SELECT 1 AS hit FROM products WHERE category_id = ?').get(id),
      ),
    defsByCategory: loadDefsByCategory(db),
  }
}

export function buildExportValidationContext(db: DatabaseSync): ExportValidationContext {
  return {
    profileExists: (id) => profileExists(db, id),
    defsByCategory: loadDefsByCategory(db),
  }
}
