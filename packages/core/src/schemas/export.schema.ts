import { z } from 'zod'

import { EXPORT_JOB_STATUSES } from '../enums'
import type { AppSetting, ExportJob, ImportMapping } from '../types'
import { idSchema, isoDateTimeSchema, nonNegativeIntSchema } from './primitives'

export const exportJobStatusSchema = z.enum(EXPORT_JOB_STATUSES)

export const exportJobSchema = z
  .strictObject({
    job_id: idSchema,
    file_name: z.string().min(1),
    file_path: z.string(),
    template_id: idSchema.nullable(),
    template_version: z.number().int().min(1).nullable(),
    selected_count: nonNegativeIntSchema,
    warnings_count: nonNegativeIntSchema,
    status: exportJobStatusSchema,
    error_message: z.string().nullable(),
    validation_snapshot: z.unknown(),
    created_at: isoDateTimeSchema,
    finished_at: isoDateTimeSchema.nullable(),
  })
  .superRefine((job, ctx) => {
    if (job.status === 'succeeded' && job.finished_at === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'succeeded export job requires finished_at',
        path: ['finished_at'],
      })
    }
  }) satisfies z.ZodType<ExportJob>

export const importMappingSchema = z.strictObject({
  mapping_id: idSchema,
  name: z.string().min(1),
  encoding: z.enum(['utf-8', 'utf-8-bom']),
  delimiter: z.enum([',', ';']),
  header_signature: z.array(z.string()),
  field_map: z.record(z.string(), z.string()),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
}) satisfies z.ZodType<ImportMapping>

export const appSettingSchema = z.strictObject({
  key: z.string().min(1),
  value: z.unknown(),
  updated_at: isoDateTimeSchema,
}) satisfies z.ZodType<AppSetting>
