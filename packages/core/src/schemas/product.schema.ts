import { z } from 'zod'

import {
  CONDITIONS,
  DESCRIPTION_LANGUAGES,
  LISTING_DELIVERY_METHODS,
  LISTING_PAYMENT_METHODS,
  LISTING_RETURN_PERIODS,
  LISTING_SHIP_FROM_COUNTRIES,
  LISTING_SHIPPING_TIMES,
  OFFER_PRODUCT_MODES,
  PACKAGE_CONDITIONS,
  PRODUCT_STATUSES,
} from '../enums'
import type { ListingSettings, ProductCreateInput } from '../types'
import {
  gtinSchema,
  idSchema,
  isoDateTimeSchema,
  nameSchema,
  nonNegativeIntSchema,
  priceSchema,
  sygnaturaSchema,
  ulidSchema,
} from './primitives'

export const productStatusSchema = z.enum(PRODUCT_STATUSES)
export const offerProductModeSchema = z.enum(OFFER_PRODUCT_MODES)
export const conditionSchema = z.enum(CONDITIONS)
export const packageConditionSchema = z.enum(PACKAGE_CONDITIONS)
export const descriptionLanguageSchema = z.enum(DESCRIPTION_LANGUAGES)

export const categoryParamValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.string()),
  z.null(),
])

export const categoryParamsSchema = z.record(z.string(), categoryParamValueSchema)

export const listingRateEntrySchema = z.strictObject({
  id: ulidSchema,
  name: z.string().min(1).max(100),
  price: priceSchema,
})

export const listingAddressEntrySchema = z.strictObject({
  id: ulidSchema,
  name: z.string().min(1).max(100),
  address_line: z.string().min(1).max(200),
  postal_city: z.string().min(1).max(100),
  country: z.string().min(2).max(2),
})

/** 上架设置：`.strictObject` 拒绝未知键；固定项按枚举 code 存。 */
export const listingSettingsSchema = z.strictObject({
  delivery_method: z.enum(LISTING_DELIVERY_METHODS).nullable().optional(),
  payment_method: z.enum(LISTING_PAYMENT_METHODS).nullable().optional(),
  shipping_time: z.enum(LISTING_SHIPPING_TIMES).nullable().optional(),
  return_period: z.enum(LISTING_RETURN_PERIODS).nullable().optional(),
  ship_from_country: z.enum(LISTING_SHIP_FROM_COUNTRIES).nullable().optional(),
  shipping_rates: z.array(listingRateEntrySchema).max(50).optional(),
  warehouses: z.array(listingAddressEntrySchema).max(50).optional(),
  return_addresses: z.array(listingAddressEntrySchema).max(50).optional(),
  payment_note: z.string().max(2000).nullable().optional(),
}) satisfies z.ZodType<ListingSettings>

/**
 * 创建入参：`.strictObject` 拒绝未知键；系统字段一律不在字段表中。
 */
export const productCreateInputSchema = z.strictObject({
  name: nameSchema,
  category_id: idSchema.nullable().optional(),
  offer_product_mode: offerProductModeSchema.optional(),
  brand: z.string().min(1).optional(),
  condition: conditionSchema.optional(),
  description_language: descriptionLanguageSchema.optional(),
  stock: nonNegativeIntSchema.optional(),
  category_params: categoryParamsSchema.optional(),
  sygnatura: sygnaturaSchema.optional(),
  price: priceSchema.nullable().optional(),
  gtin: gtinSchema.nullable().optional(),
  category_path: z.string().nullable().optional(),
  safety_info: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  manufacturer_code: z.string().max(45).nullable().optional(),
  package_condition: packageConditionSchema.nullable().optional(),
  manufacturer_profile_id: idSchema.nullable().optional(),
  responsible_person_profile_id: idSchema.nullable().optional(),
  listing_settings: listingSettingsSchema.nullable().optional(),
}) satisfies z.ZodType<ProductCreateInput>

export const productSchema = z.strictObject({
  product_id: idSchema,
  sygnatura: sygnaturaSchema,
  sygnatura_manual_override: z.boolean(),
  name: nameSchema,
  category_id: idSchema.nullable(),
  category_path: z.string().nullable(),
  offer_product_mode: offerProductModeSchema,
  gtin: gtinSchema.nullable(),
  brand: z.string().min(1),
  condition: conditionSchema,
  manufacturer_code: z.string().max(45).nullable(),
  package_condition: packageConditionSchema.nullable(),
  price: z.number().nullable(),
  stock: nonNegativeIntSchema,
  description: z.string().nullable(),
  description_language: descriptionLanguageSchema,
  safety_info: z.string().nullable(),
  safety_info_confirmed: z.boolean(),
  manufacturer_profile_id: idSchema.nullable(),
  manufacturer_snapshot: z.unknown().nullable(),
  responsible_person_profile_id: idSchema.nullable(),
  responsible_person_snapshot: z.unknown().nullable(),
  category_params: categoryParamsSchema,
  listing_settings: listingSettingsSchema.nullable(),
  product_status: productStatusSchema,
  deleted_at: isoDateTimeSchema.nullable(),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
})
