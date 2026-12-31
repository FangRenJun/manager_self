import { describe, expect, it } from 'vitest'

import type { ValidationIssueCode } from '@allegro/core'
import { ISSUE_MESSAGES, formatIssueMessage, formatIssueMessageByCode } from '@allegro/core/labels'

const ALL_CODES: ValidationIssueCode[] = [
  'REQUIRED_MISSING',
  'INPUT_INVALID',
  'NAME_TOO_LONG',
  'SYGNATURA_TOO_LONG',
  'SYGNATURA_DUPLICATE',
  'PRICE_INVALID',
  'PRICE_PRECISION_INVALID',
  'GTIN_INVALID',
  'GTIN_CHECKSUM_INVALID',
  'MANUFACTURER_CODE_TOO_LONG',
  'CATEGORY_PARAM_UNKNOWN',
  'CATEGORY_PARAM_REQUIRED_MISSING',
  'CATEGORY_PARAM_TYPE_INVALID',
  'CATEGORY_PARAM_VALUE_NOT_ALLOWED',
  'CATEGORY_PARAM_MULTI_DUPLICATE',
  'SAFETY_INFO_MISSING',
  'SAFETY_NOT_CONFIRMED',
  'PROFILE_MISSING',
  'PROFILE_IN_USE',
  'ASSET_LIMIT_EXCEEDED',
  'ASSET_THUMBNAIL_COUNT_INVALID',
  'ASSET_ORDER_DUPLICATE',
  'ASSET_SOURCE_MISSING',
  'ASSET_TOO_LARGE',
  'ASSET_UNSUPPORTED_TYPE',
  'ENTITY_DELETED',
  'STATUS_TRANSITION_INVALID',
  'TEMPLATE_FORBIDDEN_FIELD',
  'TEMPLATE_FORBIDDEN_DEFAULT',
  'TEMPLATE_DEFAULTS_INVALID',
  'TEMPLATE_POLICY_NOT_ALLOWED',
  'TEMPLATE_UNKNOWN_FIELD',
  'TEMPLATE_PROFILE_REF_INVALID',
  'TEMPLATE_PRIORITY_INVALID',
  'CATEGORY_CHANGED_PARAMS_STALE',
  'SYNC_BLOCKED_BY_CONFLICT',
  'CSV_MAPPING_INVALID',
  'EXPORT_VALIDATION_FAILED',
]

describe('ISSUE_MESSAGES', () => {
  it('覆盖全部 ValidationIssueCode 且文案非空', () => {
    for (const code of ALL_CODES) {
      expect(ISSUE_MESSAGES[code]).toBeTruthy()
      expect(formatIssueMessageByCode(code)).toBe(ISSUE_MESSAGES[code])
    }
    expect(Object.keys(ISSUE_MESSAGES)).toHaveLength(ALL_CODES.length)
  })

  it('优先使用问题自带文案，缺失时回退映射', () => {
    expect(formatIssueMessage({ code: 'PRICE_INVALID', message: '自定义文案' })).toBe('自定义文案')
    expect(formatIssueMessage({ code: 'PRICE_INVALID', message: ' ' })).toBe(ISSUE_MESSAGES.PRICE_INVALID)
  })
})
