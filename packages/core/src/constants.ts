import type { TemplateFieldPolicy } from './enums'

/** 商品字段字典（含系统字段），不含存储层专有的 `price_minor`。 */
export const PRODUCT_FIELDS = [
  'product_id',
  'sygnatura',
  'sygnatura_manual_override',
  'name',
  'category_id',
  'category_path',
  'offer_product_mode',
  'gtin',
  'brand',
  'condition',
  'manufacturer_code',
  'package_condition',
  'price',
  'stock',
  'description',
  'description_language',
  'safety_info',
  'safety_info_confirmed',
  'manufacturer_profile_id',
  'manufacturer_snapshot',
  'responsible_person_profile_id',
  'responsible_person_snapshot',
  'category_params',
  'listing_settings',
  'product_status',
  'created_at',
  'updated_at',
  'deleted_at',
] as const
export type ProductField = (typeof PRODUCT_FIELDS)[number]

/** 系统字段：模板一律不得设置。 */
export const SYSTEM_FIELDS = [
  'product_id',
  'created_at',
  'updated_at',
  'sygnatura_manual_override',
  'safety_info_confirmed',
  'manufacturer_snapshot',
  'responsible_person_snapshot',
  'deleted_at',
] as const

/** 模板不得设置：系统字段 + product_status。 */
export const TEMPLATE_FORBIDDEN_FIELDS = [...SYSTEM_FIELDS, 'product_status'] as const

/** 模板 defaults 额外禁止。 */
export const TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS = [
  ...TEMPLATE_FORBIDDEN_FIELDS,
  'price',
  'gtin',
  'sygnatura',
  'manufacturer_profile_id',
  'responsible_person_profile_id',
  'safety_info',
] as const

/** defaults 额外允许的非商品字段键。 */
export const TEMPLATE_DEFAULTS_ALLOWED_EXTRA = [
  'sygnatura_prefix',
  'sygnatura_digits',
  'listing_settings',
] as const

/** `defaults` 允许出现的全部键。 */
export const TEMPLATE_DEFAULTS_ALLOWED_KEYS = [
  ...PRODUCT_FIELDS,
  ...TEMPLATE_DEFAULTS_ALLOWED_EXTRA,
] as const

export const MUST_FILL_FIELDS = ['price', 'gtin'] as const

export const DEFAULT_SYGNATURA_PREFIX = ''
export const DEFAULT_SYGNATURA_DIGITS = 6
export const SYGNATURA_DIGITS_MIN = 1
export const SYGNATURA_DIGITS_MAX = 10
export const GTIN_ALLOWED_LENGTHS = [8, 12, 13, 14] as const

export const MAX_NAME_LENGTH = 75
export const MAX_SYGNATURA_LENGTH = 100
export const MAX_MANUFACTURER_CODE_LENGTH = 45
export const MAX_ASSETS_PER_PRODUCT = 16

/** 单张图片上限（字节）；如需单反原图可抬到 20MB，只改此常量。 */
export const MAX_ASSET_BYTES = 20 * 1024 * 1024

/** 允许的图片扩展名（不含 gif）。 */
export const ASSET_ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const

/** 字段级白名单：命中的字段只能使用其中列出的策略。 */
export const FIELD_POLICY_FIELD_RESTRICTIONS: Record<string, readonly TemplateFieldPolicy[]> = {
  price: ['must_fill', 'empty'],
  gtin: ['must_fill', 'empty'],
  sygnatura: ['prefix_auto', 'empty'],
  safety_info: ['prefill', 'empty'],
}

/** 策略级白名单：命中的策略只能用于其中列出的字段。 */
export const FIELD_POLICY_STRATEGY_RESTRICTIONS: Record<string, readonly string[]> = {
  prefix_auto: ['sygnatura'],
  profile_ref: ['manufacturer_profile_id', 'responsible_person_profile_id'],
  default_value: [
    'description',
    'name',
    'brand',
    'condition',
    'manufacturer_code',
    'package_condition',
    'stock',
    'description_language',
    'listing_settings',
  ],
}

/** 实体级保留字段名：仅用于实体级冲突或实体级 create 日志。 */
export const ENTITY_LEVEL_FIELD = '__entity__'

export const PACK_FORMAT = 'allegro-pack'
export const PACK_VERSION = 1
export const CHECKSUM_ALGORITHM = 'sha256'
