import { describe, expect, it } from 'vitest'

import { priceFromMinor, priceToMinor, validatePrice } from '../src/validation'

function codes(value: unknown): string[] {
  return validatePrice(value).issues.map((issue) => issue.code)
}

describe('T07 price conversion and validation', () => {
  it('converts PLN to grosze with rounding', () => {
    expect(priceToMinor(19.99)).toBe(1999)
    expect(priceToMinor(0.01)).toBe(1)
    expect(priceToMinor(1234.5)).toBe(123450)
    expect(priceFromMinor(1999)).toBe(19.99)
    expect(priceFromMinor(1)).toBe(0.01)
    expect(priceFromMinor(null)).toBeNull()
  })

  it('allows null/undefined for draft', () => {
    expect(validatePrice(null).ok).toBe(true)
    expect(validatePrice(undefined).ok).toBe(true)
  })

  it('rejects non numbers, zero and negatives', () => {
    expect(codes('10')).toEqual(['PRICE_INVALID'])
    expect(codes(0)).toEqual(['PRICE_INVALID'])
    expect(codes(-1)).toEqual(['PRICE_INVALID'])
    expect(codes(Number.NaN)).toEqual(['PRICE_INVALID'])
  })

  it('rejects more than two decimals', () => {
    expect(codes(19.999)).toEqual(['PRICE_PRECISION_INVALID'])
    expect(codes(0.001)).toEqual(['PRICE_PRECISION_INVALID'])
  })

  it('accepts valid prices and rejects overflow', () => {
    expect(validatePrice(19.99).ok).toBe(true)
    expect(validatePrice(0.01).ok).toBe(true)
    expect(codes(10_000_000_000)).toEqual(['PRICE_INVALID'])
  })
})
