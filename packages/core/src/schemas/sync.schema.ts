import { z } from 'zod'

import { SYNC_RUN_STATUSES } from '../enums'
import type { SyncState } from '../types'
import { changeLogSchema } from './change.schema'
import { idSchema, isoDateTimeSchema, nonNegativeIntSchema } from './primitives'

export const syncRunStatusSchema = z.enum(SYNC_RUN_STATUSES)

export const syncStateSchema = z.strictObject({
  peer_device_id: idSchema,
  peer_name: z.string(),
  peer_token: z.string().nullable(),
  last_sent_seq: nonNegativeIntSchema,
  last_received_seq: nonNegativeIntSchema,
  last_sync_at: isoDateTimeSchema.nullable(),
  sync_status: syncRunStatusSchema,
  updated_at: isoDateTimeSchema,
}) satisfies z.ZodType<SyncState>

/** `GET /sync/manifest` 的查询参数。 */
export const syncManifestQuerySchema = z.strictObject({
  since_seq: nonNegativeIntSchema.optional(),
})

/** `POST /sync/changes` 的请求体。 */
export const syncChangesRequestSchema = z.strictObject({
  device_id: idSchema,
  base_last_seq: nonNegativeIntSchema,
  changes: z.array(changeLogSchema),
})
export type SyncChangesRequest = z.infer<typeof syncChangesRequestSchema>
