import { z } from 'zod'

import { CONFLICT_RESOLUTIONS, CONFLICT_STATUSES } from '../enums'
import type { ConflictLog } from '../types'
import { changeEntityTypeSchema } from './change.schema'
import { idSchema, isoDateTimeSchema } from './primitives'

export const conflictStatusSchema = z.enum(CONFLICT_STATUSES)
export const conflictResolutionSchema = z.enum(CONFLICT_RESOLUTIONS)

export const conflictLogSchema = z
  .strictObject({
    conflict_id: idSchema,
    entity_type: changeEntityTypeSchema,
    entity_id: idSchema,
    field: z.string().min(1),
    base_value: z.unknown(),
    local_value: z.unknown(),
    remote_value: z.unknown(),
    local_changed_at: isoDateTimeSchema.nullable(),
    remote_changed_at: isoDateTimeSchema.nullable(),
    local_device_id: idSchema,
    remote_device_id: idSchema,
    local_seq: z.number().int().nullable(),
    remote_seq: z.number().int().nullable(),
    status: conflictStatusSchema,
    resolution: conflictResolutionSchema.nullable(),
    resolved_value: z.unknown(),
    resolved_at: isoDateTimeSchema.nullable(),
    created_at: isoDateTimeSchema,
    updated_at: isoDateTimeSchema,
  })
  .superRefine((conflict, ctx) => {
    if (conflict.status === 'resolved') {
      if (conflict.resolution === null || conflict.resolved_at === null) {
        ctx.addIssue({
          code: 'custom',
          message: 'resolved conflict requires resolution and resolved_at',
          path: ['status'],
        })
      }
      if (conflict.resolution === 'manual' && conflict.resolved_value == null) {
        ctx.addIssue({
          code: 'custom',
          message: 'manual resolution requires resolved_value',
          path: ['resolved_value'],
        })
      }
    } else if (conflict.resolution !== null) {
      ctx.addIssue({
        code: 'custom',
        message: 'unresolved conflict must have null resolution',
        path: ['resolution'],
      })
    }
  }) satisfies z.ZodType<ConflictLog>
