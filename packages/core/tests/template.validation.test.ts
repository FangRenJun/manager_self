import { describe, expect, it } from 'vitest'

import type { Product, ProductTemplate } from '../src/types'
import {
  nextTemplateVersion,
  resolveTemplateOrder,
  validateTemplate,
  validateTemplateApply,
  validateTemplateMatch,
} from '../src/validation'

const NOW = '2026-01-01T00:00:00.000Z'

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

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    product_id: 'p1',
    sygnatura: 'A-000001',
    sygnatura_manual_override: false,
    name: '',
    category_id: '259497',
    category_path: null,
    offer_product_mode: 'single',
    gtin: null,
    brand: 'bez marki',
    condition: 'new',
    manufacturer_code: null,
    package_condition: null,
    price: null,
    stock: 0,
    description: null,
    description_language: 'polski',
    safety_info: null,
    safety_info_confirmed: false,
    manufacturer_profile_id: null,
    manufacturer_snapshot: null,
    responsible_person_profile_id: null,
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

describe('T13/T35 defaults and forbidden fields', () => {
  it('accepts allowed defaults including digits', () => {
    expect(
      validateTemplate(makeTemplate({ defaults: { name: 'x', sygnatura_prefix: 'A-', sygnatura_digits: 8 } })).ok,
    ).toBe(true)
  })

  it('rejects forbidden defaults and unknown keys', () => {
    expect(codes(validateTemplate(makeTemplate({ defaults: { price: 10 } })))).toContain(
      'TEMPLATE_FORBIDDEN_DEFAULT',
    )
    expect(codes(validateTemplate(makeTemplate({ defaults: { nope: 1 } })))).toContain(
      'TEMPLATE_UNKNOWN_FIELD',
    )
    expect(codes(validateTemplate(makeTemplate({ defaults: { deleted_at: NOW } })))).toContain(
      'TEMPLATE_FORBIDDEN_DEFAULT',
    )
  })

  it('flags invalid sygnatura_digits before unknown-key reporting (T69)', () => {
    const result = validateTemplate(makeTemplate({ defaults: { sygnatura_digits: 0 } }))
    expect(codes(result)).toEqual(['TEMPLATE_DEFAULTS_INVALID'])
  })
})

describe('T14/T15 dual whitelist through validateTemplate', () => {
  it('accepts documented policy combinations', () => {
    expect(
      validateTemplate(
        makeTemplate({
          field_policies: {
            price: 'must_fill',
            gtin: 'empty',
            sygnatura: 'prefix_auto',
            description: 'default_value',
            name: 'prefill',
          },
        }),
      ).ok,
    ).toBe(true)
  })

  it('rejects name: prefix_auto, stock: prefix_auto, price: prefill', () => {
    for (const policies of [
      { name: 'prefix_auto' },
      { stock: 'prefix_auto' },
      { price: 'prefill' },
    ] as Array<Record<string, 'prefix_auto' | 'prefill'>>) {
      const result = validateTemplate(makeTemplate({ field_policies: policies }))
      expect(result.ok).toBe(false)
      expect(codes(result)).toContain('TEMPLATE_POLICY_NOT_ALLOWED')
    }
  })

  it('allows description: prefill (neither whitelist)', () => {
    expect(validateTemplate(makeTemplate({ field_policies: { description: 'prefill' } })).ok).toBe(true)
  })

  it('rejects forbidden policy keys', () => {
    expect(
      codes(validateTemplate(makeTemplate({ field_policies: { safety_info_confirmed: 'empty' } }))),
    ).toContain('TEMPLATE_FORBIDDEN_FIELD')
  })

  it('rejects invalid priority', () => {
    expect(codes(validateTemplate(makeTemplate({ priority: -1 })))).toContain(
      'TEMPLATE_PRIORITY_INVALID',
    )
  })
})

describe('T70/T71 reference existence', () => {  it('skips existence checks without ctx', () => {
    expect(
      validateTemplate(
        makeTemplate({
          field_policies: { manufacturer_profile_id: 'profile_ref' },
          manufacturer_profile_id: 'm1',
        }),
      ).ok,
    ).toBe(true)
  })

  it('flags missing profile references and nonexistent ids', () => {
    expect(
      codes(
        validateTemplate(
          makeTemplate({ field_policies: { manufacturer_profile_id: 'profile_ref' } }),
        ),
      ),
    ).toContain('TEMPLATE_PROFILE_REF_INVALID')

    expect(
      codes(
        validateTemplate(
          makeTemplate({
            field_policies: { manufacturer_profile_id: 'profile_ref' },
            manufacturer_profile_id: 'm1',
          }),
          { profileExists: () => false },
        ),
      ),
    ).toContain('TEMPLATE_PROFILE_REF_INVALID')
  })

  it('flags prefill without a safety template or with a missing one', () => {
    expect(codes(validateTemplate(makeTemplate({ field_policies: { safety_info: 'prefill' } })))).toContain(
      'TEMPLATE_PROFILE_REF_INVALID',
    )
    expect(
      codes(
        validateTemplate(
          makeTemplate({
            field_policies: { safety_info: 'prefill' },
            safety_info_template_id: 's1',
          }),
          { safetyInfoTemplateExists: () => false },
        ),
      ),
    ).toContain('TEMPLATE_PROFILE_REF_INVALID')
  })
})

describe('T16-T19 ordering, matching, apply, version', () => {
  it('orders by type weight, priority desc, created_at asc', () => {
    const templates = [
      makeTemplate({ template_id: 'g', template_type: 'global', priority: 9 }),
      makeTemplate({ template_id: 'm', template_type: 'manufacturer', priority: 0 }),
      makeTemplate({ template_id: 'c1', template_type: 'category', priority: 1, created_at: '2026-01-02T00:00:00.000Z' }),
      makeTemplate({ template_id: 'c2', template_type: 'category', priority: 5 }),
    ]
    expect(resolveTemplateOrder(templates).map((template) => template.template_id)).toEqual([
      'm',
      'c2',
      'c1',
      'g',
    ])
  })

  it('matches category, brand, prefix and keyword', () => {
    const product = makeProduct({ name: 'Zabawka antystresowa', sygnatura: 'A-0001' })
    expect(validateTemplateMatch(makeTemplate(), product).ok).toBe(true)
    expect(
      validateTemplateMatch(
        makeTemplate({ match_rules: { category_ids: ['259497'], sygnatura_prefixes: ['A-'] } }),
        product,
      ).ok,
    ).toBe(true)
    expect(
      validateTemplateMatch(makeTemplate({ match_rules: { category_ids: ['999'] } }), product).ok,
    ).toBe(false)
    expect(
      validateTemplateMatch(makeTemplate({ match_rules: { name_keywords: ['antystres'] } }), product).ok,
    ).toBe(true)
  })

  it('fills only empty fields unless overwrite_existing', () => {
    const template = makeTemplate({
      defaults: { name: '模板标题', stock: 5, sygnatura_prefix: 'A-' },
      field_policies: { name: 'default_value', stock: 'default_value' },
    })
    const product = makeProduct({ name: '已有标题' })

    const kept = validateTemplateApply(template, product, { overwrite_existing: false })
    expect(kept.patches.map((patch) => patch.field)).toEqual([])

    const applied = validateTemplateApply(template, product, { overwrite_existing: true })
    expect(applied.patches.map((patch) => patch.field).sort()).toEqual(['name', 'stock'])
    expect(applied.patches.find((patch) => patch.field === 'name')?.new_value).toBe('模板标题')
  })

  it('never patches price/gtin/sygnatura and bumps version by one', () => {
    const template = makeTemplate({
      defaults: { price: 10, gtin: '5901234123457', name: 'x' },
      field_policies: { price: 'must_fill', gtin: 'empty', name: 'default_value' },
    })
    const patches = validateTemplateApply(template, makeProduct(), { overwrite_existing: true }).patches
    expect(patches.map((patch) => patch.field)).toEqual(['name'])
    expect(nextTemplateVersion(3)).toBe(4)
  })
})

describe('category_defaults context validation', () => {
  const defs = [
    {
      param_id: 'material',
      category_id: '259497',
      label_pl: 'Materiał',
      label_zh: '材质',
      value_type: 'multi_enum' as const,
      required: true,
      allowed_values: ['drewno'],
      sort_order: 0,
    },
  ]

  it('does only structural checks without ctx', () => {
    expect(
      validateTemplate(makeTemplate({ category_defaults: { '259497': { nope: 'x' } } })).ok,
    ).toBe(true)
  })

  it('flags unknown categories and unknown parameter keys', () => {
    expect(
      codes(
        validateTemplate(makeTemplate({ category_defaults: { '999': {} } }), {
          categoryExists: () => false,
        }),
      ),
    ).toContain('CATEGORY_PARAM_UNKNOWN')

    expect(
      codes(
        validateTemplate(makeTemplate({ category_defaults: { '259497': { nope: 'x' } } }), {
          defsByCategory: { '259497': defs },
        }),
      ),
    ).toContain('CATEGORY_PARAM_UNKNOWN')
  })

  it('validates values when defs are provided', () => {
    expect(
      validateTemplate(makeTemplate({ category_defaults: { '259497': { material: ['drewno'] } } }), {
        defsByCategory: { '259497': defs },
      }).ok,
    ).toBe(true)

    expect(
      codes(
        validateTemplate(makeTemplate({ category_defaults: { '259497': { material: ['metal'] } } }), {
          defsByCategory: { '259497': defs },
        }),
      ),
    ).toContain('CATEGORY_PARAM_VALUE_NOT_ALLOWED')
  })
})
