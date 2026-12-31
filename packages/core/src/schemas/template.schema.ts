import { z } from 'zod'

import {
  CATEGORY_PARAM_VALUE_TYPES,
  TEMPLATE_FIELD_POLICIES,
  TEMPLATE_TYPES,
} from '../enums'
import {
  FIELD_POLICY_FIELD_RESTRICTIONS,
  FIELD_POLICY_STRATEGY_RESTRICTIONS,
  SYGNATURA_DIGITS_MAX,
  SYGNATURA_DIGITS_MIN,
  TEMPLATE_DEFAULTS_ALLOWED_KEYS,
  TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS,
  TEMPLATE_FORBIDDEN_FIELDS,
} from '../constants'
import type { ProductTemplate } from '../types'
import { categoryParamsSchema } from './product.schema'
import { idSchema, isoDateTimeSchema } from './primitives'

export const templateTypeSchema = z.enum(TEMPLATE_TYPES)
export const templateFieldPolicySchema = z.enum(TEMPLATE_FIELD_POLICIES)

export const templateMatchRulesSchema = z.strictObject({
  category_ids: z.array(z.string().min(1)).optional(),
  brand: z.array(z.string().min(1)).optional(),
  sygnatura_prefixes: z.array(z.string().min(1)).optional(),
  name_keywords: z.array(z.string().min(1)).optional(),
})

export const sygnaturaDigitsSchema = z
  .number()
  .int()
  .min(SYGNATURA_DIGITS_MIN)
  .max(SYGNATURA_DIGITS_MAX)

export const defaultsSchema = z
  .record(z.string(), z.unknown())
  .superRefine((defaults, ctx) => {
    for (const key of Object.keys(defaults)) {
      if ((TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS as readonly string[]).includes(key)) {
        ctx.addIssue({
          code: 'custom',
          message: `TEMPLATE_FORBIDDEN_DEFAULT: ${key}`,
          path: [key],
        })
        continue
      }
      if (!(TEMPLATE_DEFAULTS_ALLOWED_KEYS as readonly string[]).includes(key)) {
        ctx.addIssue({
          code: 'custom',
          message: `TEMPLATE_UNKNOWN_FIELD: ${key}`,
          path: [key],
        })
      }
    }

    const digits = defaults.sygnatura_digits
    if (digits !== undefined) {
      const valid =
        typeof digits === 'number' &&
        Number.isInteger(digits) &&
        digits >= SYGNATURA_DIGITS_MIN &&
        digits <= SYGNATURA_DIGITS_MAX
      if (!valid) {
        ctx.addIssue({
          code: 'custom',
          message: 'TEMPLATE_DEFAULTS_INVALID: sygnatura_digits must be an integer 1-10',
          path: ['sygnatura_digits'],
        })
      }
    }

    const prefix = defaults.sygnatura_prefix
    if (prefix !== undefined && typeof prefix !== 'string') {
      ctx.addIssue({
        code: 'custom',
        message: 'TEMPLATE_DEFAULTS_INVALID: sygnatura_prefix must be a string',
        path: ['sygnatura_prefix'],
      })
    }
  })

export const fieldPoliciesSchema = z
  .record(z.string(), templateFieldPolicySchema)
  .superRefine((policies, ctx) => {
    for (const [field, policy] of Object.entries(policies)) {
      if ((TEMPLATE_FORBIDDEN_FIELDS as readonly string[]).includes(field)) {
        ctx.addIssue({
          code: 'custom',
          message: `TEMPLATE_FORBIDDEN_FIELD: ${field}`,
          path: [field],
        })
        continue
      }

      const fieldRestriction = FIELD_POLICY_FIELD_RESTRICTIONS[field]
      if (fieldRestriction && !fieldRestriction.includes(policy)) {
        ctx.addIssue({
          code: 'custom',
          message: `TEMPLATE_POLICY_NOT_ALLOWED: ${field}=${policy}`,
          path: [field],
        })
        continue
      }

      const strategyRestriction = FIELD_POLICY_STRATEGY_RESTRICTIONS[policy]
      if (strategyRestriction && !strategyRestriction.includes(field)) {
        ctx.addIssue({
          code: 'custom',
          message: `TEMPLATE_POLICY_NOT_ALLOWED: ${field}=${policy}`,
          path: [field],
        })
      }
    }
  })

export const categoryDefaultsSchema = z.record(z.string(), categoryParamsSchema)

export const productTemplateSchema = z.strictObject({
  template_id: idSchema,
  name: z.string().min(1),
  template_type: templateTypeSchema,
  priority: z.number().int().min(0),
  match_rules: templateMatchRulesSchema,
  defaults: defaultsSchema,
  category_defaults: categoryDefaultsSchema,
  field_policies: fieldPoliciesSchema,
  manufacturer_profile_id: idSchema.nullable(),
  responsible_person_profile_id: idSchema.nullable(),
  safety_info_template_id: idSchema.nullable(),
  version: z.number().int().min(1),
  created_at: isoDateTimeSchema,
  updated_at: isoDateTimeSchema,
}) satisfies z.ZodType<ProductTemplate>

export const categoryParamValueTypeSchema = z.enum(CATEGORY_PARAM_VALUE_TYPES)
