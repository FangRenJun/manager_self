import type { Asset, CategoryParams, ChangeLog, Product, ProductTemplate } from '@allegro/core/web'

import { parseJson } from './settings'

/** 行 → 领域对象，字段口径与桌面 `electron/services/types.ts` 一致（`price_minor` → PLN、JSON 列解析）。 */
export function mapProductRow(row: Record<string, unknown>): Product {
  return {
    product_id: String(row.product_id),
    sygnatura: String(row.sygnatura),
    sygnatura_manual_override: Number(row.sygnatura_manual_override) === 1,
    name: String(row.name),
    category_id: (row.category_id as string | null) ?? null,
    category_path: (row.category_path as string | null) ?? null,
    offer_product_mode: row.offer_product_mode as Product['offer_product_mode'],
    gtin: (row.gtin as string | null) ?? null,
    brand: String(row.brand),
    condition: row.condition as Product['condition'],
    manufacturer_code: (row.manufacturer_code as string | null) ?? null,
    package_condition: (row.package_condition as Product['package_condition']) ?? null,
    price: row.price_minor === null || row.price_minor === undefined ? null : Number(row.price_minor) / 100,
    stock: Number(row.stock),
    description: (row.description as string | null) ?? null,
    description_language: row.description_language as Product['description_language'],
    safety_info: (row.safety_info as string | null) ?? null,
    safety_info_confirmed: Number(row.safety_info_confirmed) === 1,
    manufacturer_profile_id: (row.manufacturer_profile_id as string | null) ?? null,
    manufacturer_snapshot: parseJson(row.manufacturer_snapshot) as Product['manufacturer_snapshot'],
    responsible_person_profile_id: (row.responsible_person_profile_id as string | null) ?? null,
    responsible_person_snapshot: parseJson(row.responsible_person_snapshot) as Product['responsible_person_snapshot'],
    category_params: (parseJson(row.category_params) as CategoryParams | null) ?? {},
    listing_settings: (parseJson(row.listing_settings) as Product['listing_settings']) ?? null,
    product_status: row.product_status as Product['product_status'],
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    deleted_at: (row.deleted_at as string | null) ?? null,
  }
}

export function mapAssetRow(row: Record<string, unknown>): Asset {
  return {
    asset_id: String(row.asset_id),
    product_id: String(row.product_id),
    file_path: (row.file_path as string | null) ?? null,
    url: (row.url as string | null) ?? null,
    checksum: (row.checksum as string | null) ?? null,
    size: row.size === null || row.size === undefined ? null : Number(row.size),
    sort_order: Number(row.sort_order),
    is_thumbnail: Number(row.is_thumbnail) === 1,
    is_ai_generated: Number(row.is_ai_generated) === 1,
    needs_ai_watermark: Number(row.needs_ai_watermark) === 1,
    created_at: String(row.created_at),
    deleted_at: (row.deleted_at as string | null) ?? null,
  }
}

/** 模板行 → 领域对象：JSON 列一律解析（桌面 `templateService.mapTemplateRow` 同口径）。 */
export function mapTemplateRow(row: Record<string, unknown>): ProductTemplate {
  return {
    template_id: String(row.template_id),
    name: String(row.name),
    template_type: row.template_type as ProductTemplate['template_type'],
    priority: Number(row.priority),
    match_rules: parseJsonObject(row.match_rules) as ProductTemplate['match_rules'],
    defaults: parseJsonObject(row.defaults) as ProductTemplate['defaults'],
    category_defaults: parseJsonObject(row.category_defaults) as ProductTemplate['category_defaults'],
    field_policies: parseJsonObject(row.field_policies) as ProductTemplate['field_policies'],
    manufacturer_profile_id: (row.manufacturer_profile_id as string | null) ?? null,
    responsible_person_profile_id: (row.responsible_person_profile_id as string | null) ?? null,
    safety_info_template_id: (row.safety_info_template_id as string | null) ?? null,
    version: Number(row.version),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

function parseJsonObject(value: unknown): Record<string, unknown> {
  if (typeof value !== 'string' || value.length === 0) return {}
  try {
    const parsed = JSON.parse(value)
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function mapChangeLogRow(row: Record<string, unknown>): ChangeLog {
  return {
    change_id: String(row.change_id),
    seq: Number(row.seq),
    device_id: String(row.device_id),
    entity_type: row.entity_type as ChangeLog['entity_type'],
    entity_id: String(row.entity_id),
    field: String(row.field),
    action: row.action as ChangeLog['action'],
    old_value: parseJson(row.old_value),
    new_value: parseJson(row.new_value),
    source: row.source as ChangeLog['source'],
    changed_at: String(row.changed_at),
  }
}
