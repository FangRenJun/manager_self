import { describe, expect, it } from 'vitest'

import type { Product } from '../src/types'
import {
  applyCreateDefaults,
  validateProduct,
  validateProductCreateInput,
} from '../src/validation'

const NOW = '2026-01-01T00:00:00.000Z'

export function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    product_id: '01HX0000000000000000000001',
    sygnatura: 'A-000001',
    sygnatura_manual_override: false,
    name: 'Zabawka antystresowa',
    category_id: '259497',
    category_path: 'Dziecko - Zabawki - Antystresowe',
    offer_product_mode: 'single',
    gtin: '5901234123457',
    brand: 'bez marki',
    condition: 'new',
    manufacturer_code: null,
    package_condition: null,
    price: 19.99,
    stock: 1,
    description: null,
    description_language: 'polski',
    safety_info: 'Nie dotyczy dzieci do lat 3.',
    safety_info_confirmed: true,
    manufacturer_profile_id: '01HX0000000000000000000010',
    manufacturer_snapshot: null,
    responsible_person_profile_id: '01HX0000000000000000000011',
    responsible_person_snapshot: null,
    category_params: {},
    listing_settings: null,
    product_status: 'draft',
    deleted_at: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  }
}

function codes(result: { issues: Array<{ code: string }> }): string[] {
  return result.issues.map((issue) => issue.code)
}

describe('T03-T06 create input and defaults', () => {
  it('accepts minimal name + category_id', () => {
    expect(validateProductCreateInput({ name: 'Zabawka', category_id: '259497' }).ok).toBe(true)
  })

  it('rejects system fields in create input', () => {
    const result = validateProductCreateInput({
      name: 'Zabawka',
      category_id: '259497',
      safety_info_confirmed: true,
    })
    expect(result.ok).toBe(false)
  })

  it('applies documented defaults', () => {
    const defaults = applyCreateDefaults({ name: 'Zabawka', category_id: '259497' })
    expect(defaults).toMatchObject({
      offer_product_mode: 'single',
      brand: 'bez marki',
      condition: 'new',
      description_language: 'polski',
      stock: 0,
      category_params: {},
    listing_settings: null,
      price: null,
      gtin: null,
      safety_info_confirmed: false,
      deleted_at: null,
    })
  })

  it('rejects over-long names and duplicate sygnatura', () => {
    expect(codes(validateProduct({ name: 'x'.repeat(76), sygnatura: 'A-1' }, { stage: 'draft' }))).toContain(
      'NAME_TOO_LONG',
    )
    expect(
      codes(
        validateProduct(
          { name: 'x', sygnatura: 'A-1' },
          { stage: 'draft', existingSygnaturas: ['A-1'] },
        ),
      ),
    ).toContain('SYGNATURA_DUPLICATE')
  })
})

describe('T27-T30 product stage matrix', () => {
  it('allows draft with missing ready-only fields', () => {
    const result = validateProduct(
      { name: 'x', sygnatura: 'A-1', category_id: '259497' },
      { stage: 'draft' },
    )
    expect(result.ok).toBe(true)
  })

  it('reports ready/export requirements', () => {
    const result = validateProduct(
      { name: 'x', sygnatura: 'A-1', category_id: '259497' },
      { stage: 'ready' },
    )
    expect(codes(result)).toEqual(
      expect.arrayContaining([
        'REQUIRED_MISSING',
        'PRICE_INVALID',
        'PROFILE_MISSING',
        'SAFETY_INFO_MISSING',
        'SAFETY_NOT_CONFIRMED',
      ]),
    )
  })

  it('warns for missing category_path at ready but errors at export', () => {
    const ready = validateProduct(makeProduct({ category_path: null }), { stage: 'ready' })
    const pathIssue = ready.issues.find((issue) => issue.field === 'category_path')
    expect(pathIssue?.severity).toBe('warning')
    expect(ready.ok).toBe(true)

    const exported = validateProduct(makeProduct({ category_path: null }), { stage: 'export' })
    expect(exported.ok).toBe(false)
    expect(codes(exported)).toContain('REQUIRED_MISSING')
  })

  it('accepts a complete ready product and checks profile existence', () => {
    expect(
      validateProduct(makeProduct(), { stage: 'ready', profileExists: () => true }).ok,
    ).toBe(true)
    expect(
      codes(validateProduct(makeProduct(), { stage: 'ready', profileExists: () => false })),
    ).toContain('PROFILE_MISSING')
  })

  it('blocks deleted products on export', () => {
    const result = validateProduct(makeProduct({ deleted_at: NOW }), { stage: 'export' })
    expect(codes(result)).toContain('ENTITY_DELETED')
  })

  it('skips category params check when defsByCategory is absent (T73)', () => {
    const params = { unknown_param: 'x' }
    const withoutDefs = validateProduct(
      { name: 'x', sygnatura: 'A-1', category_id: '259497', category_params: params },
      { stage: 'draft' },
    )
    expect(codes(withoutDefs)).not.toContain('CATEGORY_PARAM_UNKNOWN')

    const withDefs = validateProduct(
      { name: 'x', sygnatura: 'A-1', category_id: '259497', category_params: params },
      { stage: 'draft', defsByCategory: { '259497': [] } },
    )
    expect(codes(withDefs)).toContain('CATEGORY_PARAM_UNKNOWN')
  })
})
