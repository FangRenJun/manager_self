import { describe, expect, it } from 'vitest'

import type { CategoryParamDef } from '../src/types'
import {
  checkCategoryChange,
  validateCategoryParamValue,
  validateCategoryParams,
} from '../src/validation'

const MATERIAL: CategoryParamDef = {
  param_id: 'material',
  category_id: '259497',
  label_pl: 'Materiał',
  label_zh: '材质',
  value_type: 'multi_enum',
  required: true,
  allowed_values: ['drewno', 'plastik'],
  sort_order: 0,
}

const SIZE: CategoryParamDef = {
  param_id: 'size',
  category_id: '259497',
  label_pl: 'Rozmiar',
  label_zh: '尺寸',
  value_type: 'enum',
  required: false,
  allowed_values: ['S', 'M'],
  sort_order: 1,
}

const DEFS = [MATERIAL, SIZE]

function codes(result: { issues: Array<{ code: string }> }): string[] {
  return result.issues.map((issue) => issue.code)
}

describe('T31-T34 category params', () => {
  it('accepts valid multi_enum and rejects duplicates / disallowed values', () => {
    expect(
      validateCategoryParams({ material: ['drewno', 'plastik'] }, DEFS, 'ready').ok,
    ).toBe(true)
    expect(codes(validateCategoryParams({ material: ['drewno', 'drewno'] }, DEFS, 'ready'))).toContain(
      'CATEGORY_PARAM_MULTI_DUPLICATE',
    )
    expect(codes(validateCategoryParams({ material: ['metal'] }, DEFS, 'ready'))).toContain(
      'CATEGORY_PARAM_VALUE_NOT_ALLOWED',
    )
  })

  it('rejects arrays for enum and wrong primitive types', () => {
    expect(codes(validateCategoryParams({ material: ['drewno'], size: ['S'] }, DEFS, 'ready'))).toContain(
      'CATEGORY_PARAM_TYPE_INVALID',
    )
    expect(codes(validateCategoryParamValue(MATERIAL, 5))).toContain('CATEGORY_PARAM_TYPE_INVALID')
  })

  it('downgrades required-missing to warning at draft', () => {
    const draft = validateCategoryParams({}, DEFS, 'draft')
    expect(draft.ok).toBe(true)
    expect(draft.issues.every((issue) => issue.severity === 'warning')).toBe(true)

    const ready = validateCategoryParams({}, DEFS, 'ready')
    expect(ready.ok).toBe(false)
    expect(codes(ready)).toContain('CATEGORY_PARAM_REQUIRED_MISSING')
  })

  it('reports unknown parameter keys', () => {
    expect(codes(validateCategoryParams({ nope: 'x' }, DEFS, 'draft'))).toContain(
      'CATEGORY_PARAM_UNKNOWN',
    )
  })
})

describe('T72 checkCategoryChange', () => {
  it('returns ok when the category does not change', () => {
    expect(checkCategoryChange('259497', '259497', { stale: 'x' }, DEFS).ok).toBe(true)
  })

  it('flags keys missing from nextDefs as stale', () => {
    const result = checkCategoryChange('100', '259497', { material: ['drewno'], old_param: 'x' }, [MATERIAL])
    expect(result.ok).toBe(false)
    expect(result.issues.map((issue) => issue.code)).toEqual(['CATEGORY_CHANGED_PARAMS_STALE'])
    expect(result.issues[0]?.field).toBe('category_params.old_param')
  })
})
