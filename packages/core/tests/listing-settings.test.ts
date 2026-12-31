import { describe, expect, it } from 'vitest'

import type { ListingSettings, Product, ProductTemplate } from '../src/types'
import {
  applyCreateDefaults,
  validateForExport,
  validateProductCreateInput,
  validateTemplate,
} from '../src/validation'

const NOW = '2026-01-01T00:00:00.000Z'
const ULID_A = '01HX0000000000000000000001'
const ULID_B = '01HX0000000000000000000002'

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    product_id: 'p1',
    sygnatura: 'A-000001',
    sygnatura_manual_override: false,
    name: 'Zabawka',
    category_id: '259497',
    category_path: 'Dom i Ogród/Kuchnia',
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
    safety_info: 'Opis bezpieczeństwa',
    safety_info_confirmed: true,
    manufacturer_profile_id: 'prof-1',
    manufacturer_snapshot: null,
    responsible_person_profile_id: 'prof-2',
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

function makeTemplate(overrides: Partial<ProductTemplate> = {}): ProductTemplate {
  return {
    template_id: 'tpl-1',
    name: '默认模板',
    template_type: 'global',
    priority: 0,
    match_rules: {},
    defaults: {},
    category_defaults: {},
    field_policies: {},
    manufacturer_profile_id: null,
    responsible_person_profile_id: null,
    safety_info_template_id: null,
    version: 1,
    created_at: NOW,
    updated_at: NOW,
    ...overrides,
  }
}

const VALID_SETTINGS: ListingSettings = {
  delivery_method: 'courier',
  payment_method: 'bank_transfer',
  shipping_time: '48h',
  return_period: '14d',
  ship_from_country: 'PL',
  shipping_rates: [{ id: ULID_A, name: 'Kurier standard', price: 12.99 }],
  warehouses: [
    { id: ULID_B, name: 'Magazyn', address_line: 'ul. Testowa 1', postal_city: '00-001 Warszawa', country: 'PL' },
  ],
  payment_note: 'Przelew w 3 dni',
}

describe('A1 listing_settings 契约', () => {
  it('创建入参接受合法结构', () => {
    const result = validateProductCreateInput({
      name: 'Zabawka',
      category_id: '259497',
      listing_settings: VALID_SETTINGS,
    })
    expect(result.ok).toBe(true)
  })

  it('拒绝未知键与非枚举 code', () => {
    const unknownKey = validateProductCreateInput({
      name: 'Zabawka',
      category_id: '259497',
      listing_settings: { delivery_method: 'courier', extra: true },
    })
    expect(unknownKey.ok).toBe(false)
    expect(unknownKey.issues.some((issue) => issue.code === 'INPUT_INVALID')).toBe(true)

    const badCode = validateProductCreateInput({
      name: 'Zabawka',
      category_id: '259497',
      listing_settings: { delivery_method: 'dron' },
    })
    expect(badCode.ok).toBe(false)
  })

  it('自定义项必须带 ULID', () => {
    const result = validateProductCreateInput({
      name: 'Zabawka',
      category_id: '259497',
      listing_settings: { shipping_rates: [{ id: 'x', name: 'Kurier', price: 1 }] },
    })
    expect(result.ok).toBe(false)
  })

  it('applyCreateDefaults 透传 listing_settings', () => {
    expect(applyCreateDefaults({ name: 'A', category_id: '1' }).listing_settings).toBeNull()
    expect(
      applyCreateDefaults({ name: 'A', category_id: '1', listing_settings: VALID_SETTINGS })
        .listing_settings,
    ).toEqual(VALID_SETTINGS)
  })
})

describe('A1 模板 defaults.listing_settings', () => {
  it('合法结构通过校验', () => {
    const result = validateTemplate(makeTemplate({ defaults: { listing_settings: VALID_SETTINGS } }))
    expect(result.ok).toBe(true)
  })

  it('非法结构报 TEMPLATE_DEFAULTS_INVALID', () => {
    const result = validateTemplate(
      makeTemplate({ defaults: { listing_settings: { delivery_method: 'dron' } } }),
    )
    expect(result.ok).toBe(false)
    expect(result.issues.some((issue) => issue.code === 'TEMPLATE_DEFAULTS_INVALID')).toBe(true)
  })

  it('policy 允许 default_value', () => {
    const result = validateTemplate(
      makeTemplate({
        defaults: { listing_settings: VALID_SETTINGS },
        field_policies: { listing_settings: 'default_value' },
      }),
    )
    expect(result.ok).toBe(true)
  })
})

describe('A1 导出校验', () => {
  it('未配置上架设置只给 warning，不阻塞', () => {
    const result = validateForExport([makeProduct()], {
      profileExists: () => true,
      defsByCategory: {},
    })
    expect(result.ok).toBe(true)
    expect(result.warnings_count).toBeGreaterThanOrEqual(1)
    expect(result.warnings.some((issue) => issue.field === 'listing_settings')).toBe(true)
  })

  it('已配置上架设置不产生该 warning', () => {
    const result = validateForExport([makeProduct({ listing_settings: VALID_SETTINGS })], {
      profileExists: () => true,
      defsByCategory: {},
    })
    expect(result.warnings.some((issue) => issue.field === 'listing_settings')).toBe(false)
  })
})
