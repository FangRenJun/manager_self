import { describe, expect, it } from 'vitest'

import {
  CHANGE_ACTIONS,
  CHANGE_ENTITY_TYPES,
  CHANGE_SOURCES,
  CONFLICT_RESOLUTIONS,
  CONFLICT_STATUSES,
  COUNTER_SCOPES,
  DESCRIPTION_LANGUAGES,
  EXPORT_JOB_STATUSES,
  OFFER_PRODUCT_MODES,
  PACKAGE_CONDITIONS,
  PACK_EXPORT_TYPES,
  PRODUCT_STATUSES,
  SYNC_RUN_STATUSES,
  TEMPLATE_FIELD_POLICIES,
  TEMPLATE_TYPES,
} from '../src/enums'
import {
  DEFAULT_SYGNATURA_DIGITS,
  GTIN_ALLOWED_LENGTHS,
  SYSTEM_FIELDS,
  TEMPLATE_DEFAULTS_ALLOWED_EXTRA,
  TEMPLATE_DEFAULTS_ALLOWED_KEYS,
  TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS,
  TEMPLATE_FORBIDDEN_FIELDS,
} from '../src/constants'

describe('T01 enums', () => {
  it('exposes all Phase 1 enum values', () => {
    expect(PRODUCT_STATUSES).toEqual(['draft', 'ready', 'exported', 'archived'])
    expect(OFFER_PRODUCT_MODES).toEqual(['single', 'multi'])
    expect(PACKAGE_CONDITIONS).toEqual(['original', 'damaged', 'missing'])
    expect(DESCRIPTION_LANGUAGES).toEqual(['polski'])
    expect(TEMPLATE_FIELD_POLICIES).toEqual([
      'prefill',
      'must_fill',
      'default_value',
      'prefix_auto',
      'profile_ref',
      'empty',
    ])
    expect(TEMPLATE_TYPES).toEqual(['manufacturer', 'category', 'global'])
    expect(COUNTER_SCOPES).toEqual(['template', 'manufacturer', 'global'])
    expect(CHANGE_ENTITY_TYPES).toHaveLength(6)
    expect(CHANGE_ACTIONS).toEqual(['create', 'update', 'delete'])
    expect(CONFLICT_STATUSES).toEqual(['unresolved', 'resolved'])
    expect(CONFLICT_RESOLUTIONS).toEqual(['keep_local', 'keep_remote', 'manual'])
    expect(SYNC_RUN_STATUSES).toContain('blocked_by_conflict')
    expect(EXPORT_JOB_STATUSES).toHaveLength(5)
    expect(PACK_EXPORT_TYPES).toEqual(['full', 'changes'])
  })

  it('includes remote in ChangeSource', () => {
    expect(CHANGE_SOURCES).toEqual(['desktop', 'mobile', 'import', 'pack', 'remote'])
  })
})

describe('T02 constants', () => {
  it('system fields contain 8 entries including deleted_at', () => {
    expect(SYSTEM_FIELDS).toHaveLength(8)
    expect(SYSTEM_FIELDS).toContain('deleted_at')
    expect(SYSTEM_FIELDS).toContain('safety_info_confirmed')
    expect(new Set(SYSTEM_FIELDS).size).toBe(SYSTEM_FIELDS.length)
  })

  it('template forbidden fields = system fields + product_status', () => {
    expect(TEMPLATE_FORBIDDEN_FIELDS).toHaveLength(9)
    expect(TEMPLATE_FORBIDDEN_FIELDS).toContain('product_status')
    for (const field of SYSTEM_FIELDS) {
      expect(TEMPLATE_FORBIDDEN_FIELDS).toContain(field)
    }
  })

  it('defaults forbidden list covers must-fill and archive references', () => {
    for (const field of ['price', 'gtin', 'sygnatura', 'safety_info']) {
      expect(TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS).toContain(field)
    }
    for (const field of ['manufacturer_profile_id', 'responsible_person_profile_id', 'deleted_at']) {
      expect(TEMPLATE_DEFAULTS_FORBIDDEN_FIELDS).toContain(field)
    }
    expect(TEMPLATE_DEFAULTS_ALLOWED_EXTRA).toEqual([
      'sygnatura_prefix',
      'sygnatura_digits',
      'listing_settings',
    ])
    expect(TEMPLATE_DEFAULTS_ALLOWED_KEYS).toContain('sygnatura_digits')
    expect(TEMPLATE_DEFAULTS_ALLOWED_KEYS).toContain('name')
  })

  it('keeps numeric defaults aligned with the spec', () => {
    expect(DEFAULT_SYGNATURA_DIGITS).toBe(6)
    expect(GTIN_ALLOWED_LENGTHS).toEqual([8, 12, 13, 14])
  })
})
