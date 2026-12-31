import { z } from 'zod'

import { COUNTER_SCOPES } from '../enums'
import { SYGNATURA_DIGITS_MAX, SYGNATURA_DIGITS_MIN } from '../constants'
import type { CodeCounter } from '../types'
import { isoDateTimeSchema, nonNegativeIntSchema } from './primitives'

export const counterScopeSchema = z.enum(COUNTER_SCOPES)

export const codeCounterSchema = z
  .strictObject({
    template_id: z.string(),
    scope: counterScopeSchema,
    scope_ref_id: z.string(),
    prefix: z.string(),
    current_seq: nonNegativeIntSchema,
    digits: z.number().int().min(SYGNATURA_DIGITS_MIN).max(SYGNATURA_DIGITS_MAX),
    updated_at: isoDateTimeSchema,
  })
  .superRefine((counter, ctx) => {
    const scopeValid =
      (counter.scope === 'global' && counter.scope_ref_id === '') ||
      (counter.scope === 'template' &&
        counter.template_id !== '' &&
        counter.scope_ref_id === counter.template_id) ||
      (counter.scope === 'manufacturer' && counter.scope_ref_id !== '')

    if (!scopeValid) {
      ctx.addIssue({
        code: 'custom',
        message: 'counter scope and scope_ref_id are inconsistent',
        path: ['scope'],
      })
    }
  }) satisfies z.ZodType<CodeCounter>
