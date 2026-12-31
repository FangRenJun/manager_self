import { z } from 'zod'

import { GTIN_ALLOWED_LENGTHS, MAX_NAME_LENGTH, MAX_SYGNATURA_LENGTH } from '../constants'

export const idSchema = z.string().min(1)
export const ulidSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'must be a ULID')
export const isoDateTimeSchema = z.string().min(1)
export const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, 'must be lowercase sha256 hex')
export const nameSchema = z.string().min(1).max(MAX_NAME_LENGTH)
export const sygnaturaSchema = z.string().min(1).max(MAX_SYGNATURA_LENGTH)

// 与 `validatePrice` 同口径：浮点表示误差（19.99*100=1998.99…）不应误判为超过两位小数
export const priceSchema = z
  .number()
  .positive()
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) <= 1e-9, {
    message: 'PRICE_PRECISION_INVALID: at most 2 decimal places',
  })

export const gtinSchema = z
  .string()
  .regex(/^\d+$/, 'GTIN_INVALID: digits only')
  .refine(
    (value) => (GTIN_ALLOWED_LENGTHS as readonly number[]).includes(value.length),
    { message: 'GTIN_INVALID: length must be 8/12/13/14' },
  )

export const nonNegativeIntSchema = z.number().int().min(0)
