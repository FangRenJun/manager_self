import { describe, expect, it } from 'vitest'

import type { ExportValidationContext, Product } from '../src/types'
import { validateForExport } from '../src/validation'

const NOW = '2026-01-01T00:00:00.000Z'

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    product_id: 'p1',
    sygnatura: 'A-000001',
    sygnatura_manual_override: false,
    name: 'Zabawka',
    category_id: '259497',
    category_path: 'Dziecko - Zabawki',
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
    safety_info: 'Brak przeciwwskazań.',
    safety_info_confirmed: true,
    manufacturer_profile_id: 'm1',
    manufacturer_snapshot: null,
    responsible_person_profile_id: 'r1',
    responsible_person_snapshot: null,
    category_params: {},
    listing_settings: null,
    product_status: 'ready',
    deleted_at: null,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  }
}

function makeCtx(): ExportValidationContext {
  return { defsByCategory: {}, profileExists: () => true }
}

describe('T36 export validation', () => {
  it('passes a complete ready product', () => {
    const result = validateForExport([makeProduct()], makeCtx())
    expect(result.ok).toBe(true)
    expect(result.passed).toEqual(['p1'])
    expect(result.blocked).toEqual([])
  })

  it('blocks deleted products without adding them to passed', () => {
    const deleted = makeProduct({ product_id: 'p2', sygnatura: 'A-2', deleted_at: NOW })
    const result = validateForExport([makeProduct(), deleted], makeCtx())
    expect(result.passed).toEqual(['p1'])
    expect(result.blocked.map((item) => item.product_id)).toEqual(['p2'])
    expect(result.blocked[0]?.issues.map((issue) => issue.code)).toContain('ENTITY_DELETED')
    expect(result.ok).toBe(false)
  })

  it('blocks incomplete products and non-ready statuses', () => {
    const incomplete = makeProduct({ product_id: 'p3', sygnatura: 'A-3', gtin: null })
    const draft = makeProduct({ product_id: 'p4', sygnatura: 'A-4', product_status: 'draft' })
    const result = validateForExport([incomplete, draft], makeCtx())
    expect(result.passed).toEqual([])
    expect(result.blocked).toHaveLength(2)
    expect(result.blocked[1]?.issues.map((issue) => issue.code)).toContain(
      'STATUS_TRANSITION_INVALID',
    )
  })

  it('collects warnings without blocking', () => {
    const withWarning = makeProduct({ gtin: '5901234123450' })
    const result = validateForExport([withWarning], makeCtx())
    expect(result.ok).toBe(true)
    expect(result.warnings_count).toBeGreaterThan(0)
  })

  it('does not emit NAME_TOO_LONG at export stage (76 chars)', () => {
    const tooLong = makeProduct({ name: 'x'.repeat(76) })
    const baseline = validateForExport([makeProduct()], makeCtx())
    const result = validateForExport([tooLong], makeCtx())
    expect(result.ok).toBe(true)
    expect(result.passed).toEqual(['p1'])
    expect(result.warnings.some((issue) => issue.code === 'NAME_TOO_LONG')).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'NAME_TOO_LONG')).toBe(false)
    // 76 字符不额外计入 warnings_count（口径与 75 字符一致，只剩 listing_settings 之类既有 warning）
    expect(result.warnings_count).toBe(baseline.warnings_count)
  })

  it('does not warn at exactly 75 characters', () => {
    const exact = makeProduct({ name: 'x'.repeat(75) })
    const result = validateForExport([exact], makeCtx())
    expect(result.warnings.some((issue) => issue.code === 'NAME_TOO_LONG')).toBe(false)
  })

  it('does not mutate the input array', () => {
    const products = [makeProduct()]
    const snapshot = JSON.stringify(products)
    validateForExport(products, makeCtx())
    expect(JSON.stringify(products)).toBe(snapshot)
  })

  it('requires defsByCategory in the export context (T74)', () => {
    function typeLevelCheck(): void {
      // @ts-expect-error ExportValidationContext 必须提供 defsByCategory
      const ctx: ExportValidationContext = { profileExists: () => true }
      void ctx
    }
    void typeLevelCheck
    expect(true).toBe(true)
  })
})
