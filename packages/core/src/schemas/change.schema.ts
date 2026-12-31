import { z } from 'zod'

import { CHANGE_ACTIONS, CHANGE_ENTITY_TYPES, CHANGE_SOURCES } from '../enums'
import type { ChangeLog } from '../types'
import { idSchema, isoDateTimeSchema, nonNegativeIntSchema } from './primitives'

export const changeEntityTypeSchema = z.enum(CHANGE_ENTITY_TYPES)
export const changeActionSchema = z.enum(CHANGE_ACTIONS)
export const changeSourceSchema = z.enum(CHANGE_SOURCES)

export const changeLogSchema = z.strictObject({
  change_id: idSchema,
  seq: nonNegativeIntSchema,
  device_id: idSchema,
  entity_type: changeEntityTypeSchema,
  entity_id: idSchema,
  field: z.string().min(1),
  action: changeActionSchema,
  old_value: z.unknown(),
  new_value: z.unknown(),
  source: changeSourceSchema,
  changed_at: isoDateTimeSchema,
}) satisfies z.ZodType<ChangeLog>
