import { z } from 'zod'

import type { Asset } from '../types'
import { idSchema, isoDateTimeSchema, nonNegativeIntSchema, sha256HexSchema } from './primitives'

/** 资产入参：`file_path` 与 `url` 至少一个非空（空串归一化为 null）。 */
export const assetInputSchema = z
  .strictObject({
    asset_id: idSchema.optional(),
    file_path: z.string().nullable().optional(),
    url: z.string().nullable().optional(),
    checksum: sha256HexSchema.nullable().optional(),
    size: nonNegativeIntSchema.nullable().optional(),
    sort_order: nonNegativeIntSchema,
    is_thumbnail: z.boolean().optional(),
    is_ai_generated: z.boolean().optional(),
    needs_ai_watermark: z.boolean().optional(),
  })
  .refine(
    (asset) => Boolean(asset.file_path?.trim()) || Boolean(asset.url?.trim()),
    { message: 'ASSET_SOURCE_MISSING: file_path or url required' },
  )

export const assetSchema = z.strictObject({
  asset_id: idSchema,
  product_id: idSchema,
  file_path: z.string().nullable(),
  url: z.string().nullable(),
  checksum: sha256HexSchema.nullable(),
  size: nonNegativeIntSchema.nullable(),
  sort_order: nonNegativeIntSchema,
  is_thumbnail: z.boolean(),
  is_ai_generated: z.boolean(),
  needs_ai_watermark: z.boolean(),
  deleted_at: isoDateTimeSchema.nullable(),
  created_at: isoDateTimeSchema,
}) satisfies z.ZodType<Asset>

/** 资产列表：结构校验；数量/缩略图/排序规则在 `validation/` 按阶段执行。 */
export const assetListSchema = z.array(assetInputSchema)
