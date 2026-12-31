import type {
  Condition,
  DescriptionLanguage,
  ListingDeliveryMethod,
  ListingPaymentMethod,
  ListingReturnPeriod,
  ListingShipFromCountry,
  ListingShippingTime,
  OfferProductMode,
  PackageCondition,
  ProductStatus,
} from '../enums'

export type CategoryParamValue = string | number | boolean | string[] | null
export type CategoryParams = Record<string, CategoryParamValue>

/** 自定义上架设置条目（运费价目表/仓库地址/退货地址），`id` 为 ULID。 */
export interface ListingRateEntry {
  id: string
  name: string
  price: number
}

export interface ListingAddressEntry {
  id: string
  name: string
  address_line: string
  postal_city: string
  country: string
}

/** 上架设置：固定项按 code 存，自定义项为带 `id` 的数组。 */
export interface ListingSettings {
  delivery_method?: ListingDeliveryMethod | null
  payment_method?: ListingPaymentMethod | null
  shipping_time?: ListingShippingTime | null
  return_period?: ListingReturnPeriod | null
  ship_from_country?: ListingShipFromCountry | null
  shipping_rates?: ListingRateEntry[]
  warehouses?: ListingAddressEntry[]
  return_addresses?: ListingAddressEntry[]
  payment_note?: string | null
}

export interface ProfileSnapshot {
  profile_id: string
  name: string
  address_line: string
  postal_city: string
  country: string
  email: string
  phone: string
  snapshot_at: string
}

/** 领域模型：`price` 为 PLN 数值，`price_minor` 不出现在领域类型中。 */
export interface Product {
  product_id: string
  sygnatura: string
  sygnatura_manual_override: boolean
  name: string
  category_id: string | null
  category_path: string | null
  offer_product_mode: OfferProductMode
  gtin: string | null
  brand: string
  condition: Condition
  manufacturer_code: string | null
  package_condition: PackageCondition | null
  price: number | null
  stock: number
  description: string | null
  description_language: DescriptionLanguage
  safety_info: string | null
  safety_info_confirmed: boolean
  manufacturer_profile_id: string | null
  manufacturer_snapshot: ProfileSnapshot | null
  responsible_person_profile_id: string | null
  responsible_person_snapshot: ProfileSnapshot | null
  category_params: CategoryParams
  listing_settings: ListingSettings | null
  product_status: ProductStatus
  deleted_at: string | null
  created_at: string
  updated_at: string
}

/** 创建入参：系统字段一律不得出现（对象字面量多键会在类型层报错）。 */
export interface ProductCreateInput {
  name: string
  category_id?: string | null
  offer_product_mode?: OfferProductMode
  brand?: string
  condition?: Condition
  description_language?: DescriptionLanguage
  stock?: number
  category_params?: CategoryParams
  sygnatura?: string
  price?: number | null
  gtin?: string | null
  category_path?: string | null
  safety_info?: string | null
  description?: string | null
  manufacturer_code?: string | null
  package_condition?: PackageCondition | null
  manufacturer_profile_id?: string | null
  responsible_person_profile_id?: string | null
  listing_settings?: ListingSettings | null
}

export interface Asset {
  asset_id: string
  product_id: string
  file_path: string | null
  url: string | null
  checksum: string | null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
  deleted_at: string | null
  created_at: string
}
