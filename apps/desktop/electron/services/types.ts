import type {
  Asset,
  CategoryParams,
  ChangeLog,
  Condition,
  DescriptionLanguage,
  OfferProductMode,
  PackageCondition,
  Product,
  ProductStatus,
  ProductTemplate,
} from '@allegro/core'

/** 档案记录（制造商 / 负责人共用结构）。 */
export interface ProfileRecord {
  profile_id: string
  name: string
  address_line: string
  postal_city: string
  country: string
  email: string
  phone: string
  created_at: string
  updated_at: string
}

export interface ProductListFilter {
  query?: string
  status?: ProductStatus | null
  categoryId?: string | null
  includeDeleted?: boolean
  page?: number
  pageSize?: number
}

export interface ProductListItem {
  product_id: string
  sygnatura: string
  name: string
  brand: string
  category_path: string | null
  product_status: ProductStatus
  price: number | null
  stock: number
  description_excerpt: string
  updated_at: string
  deleted_at: string | null
}

export interface ProductListResult {
  items: ProductListItem[]
  total: number
}

export interface ProductDetail {
  product: Product
  assets: Asset[]
  changeLogs: ChangeLog[]
}

export type ProfileRow = ProfileRecord
export type TemplateRow = ProductTemplate

function parseJson(value: unknown): unknown {
  if (typeof value !== 'string' || value.length === 0) return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export function mapProductRow(row: Record<string, unknown>): Product {
  return {
    product_id: String(row.product_id),
    sygnatura: String(row.sygnatura),
    sygnatura_manual_override: Number(row.sygnatura_manual_override) === 1,
    name: String(row.name),
    category_id: (row.category_id as string | null) ?? null,
    category_path: (row.category_path as string | null) ?? null,
    offer_product_mode: row.offer_product_mode as OfferProductMode,
    gtin: (row.gtin as string | null) ?? null,
    brand: String(row.brand),
    condition: row.condition as Condition,
    manufacturer_code: (row.manufacturer_code as string | null) ?? null,
    package_condition: (row.package_condition as PackageCondition | null) ?? null,
    price: row.price_minor === null || row.price_minor === undefined ? null : Number(row.price_minor) / 100,
    stock: Number(row.stock),
    description: (row.description as string | null) ?? null,
    description_language: row.description_language as DescriptionLanguage,
    safety_info: (row.safety_info as string | null) ?? null,
    safety_info_confirmed: Number(row.safety_info_confirmed) === 1,
    manufacturer_profile_id: (row.manufacturer_profile_id as string | null) ?? null,
    manufacturer_snapshot: parseJson(row.manufacturer_snapshot) as Product['manufacturer_snapshot'],
    responsible_person_profile_id: (row.responsible_person_profile_id as string | null) ?? null,
    responsible_person_snapshot: parseJson(row.responsible_person_snapshot) as Product['responsible_person_snapshot'],
    category_params: (parseJson(row.category_params) as CategoryParams | null) ?? {},
    listing_settings: (parseJson(row.listing_settings) as Product['listing_settings']) ?? null,
    product_status: row.product_status as ProductStatus,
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
