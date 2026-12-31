import { z } from 'zod'

import { PACK_EXPORT_TYPES } from '../enums'
import { PACK_FORMAT, PACK_VERSION } from '../constants'
import type { AllegroPackManifest, PackAssetEntry } from '../types'
import {
  idSchema,
  isoDateTimeSchema,
  nonNegativeIntSchema,
  sha256HexSchema,
} from './primitives'

export const packExportTypeSchema = z.enum(PACK_EXPORT_TYPES)

export const packAssetEntrySchema = z.strictObject({
  asset_id: idSchema,
  product_id: idSchema,
  url: z.string().nullable(),
  checksum: sha256HexSchema.nullable(),
  size: nonNegativeIntSchema.nullable(),
  sort_order: nonNegativeIntSchema,
  is_thumbnail: z.boolean(),
  is_ai_generated: z.boolean(),
  needs_ai_watermark: z.boolean(),
}) satisfies z.ZodType<PackAssetEntry>

export const allegroPackManifestSchema = z
  .strictObject({
    format: z.literal(PACK_FORMAT),
    pack_version: z.literal(PACK_VERSION),
    export_type: packExportTypeSchema,
    base_last_seq: nonNegativeIntSchema,
    record_count: nonNegativeIntSchema,
    includes_assets: z.boolean(),
    created_at: isoDateTimeSchema,
    device_id: idSchema,
    app_version: z.string().min(1),
    checksum_algorithm: z.literal('sha256'),
    checksum: sha256HexSchema,
  })
  .superRefine((manifest, ctx) => {
    if (manifest.export_type === 'full' && manifest.base_last_seq !== 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'full pack requires base_last_seq = 0',
        path: ['base_last_seq'],
      })
    }
  }) satisfies z.ZodType<AllegroPackManifest>
