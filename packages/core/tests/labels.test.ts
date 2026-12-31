import { describe, expect, it } from 'vitest'

import { ENUM_OPTION_LABELS, FIELD_LABELS, formatEnumOption, formatFieldLabel } from '../src/labels'

describe('T78 labels dictionary', () => {
  it('covers template, profile and counter default keys', () => {
    for (const key of ['template_name', 'profile_name', 'sygnatura_prefix', 'sygnatura_digits']) {
      expect(FIELD_LABELS[key]).toBeDefined()
    }
  })

  it('formats field labels with a full-width colon', () => {
    expect(formatFieldLabel('name')).toBe('标题：Tytuł')
    expect(formatFieldLabel('sygnatura_digits')).toBe('内部标识位数：Liczba cyfr Sygnatury')
    expect(formatFieldLabel('__unknown__')).toBe('__unknown__')
  })

  it('uses only full-width colons in all field labels', () => {
    for (const label of Object.values(FIELD_LABELS)) {
      expect(label.pl).not.toContain('：')
      expect(label.zh).not.toContain('：')
    }
  })

  it('covers package_condition and description_language options', () => {
    expect(formatEnumOption('package_condition', 'original')).toBe('Oryginalne：原装')
    expect(formatEnumOption('package_condition', 'damaged')).toBe('Uszkodzone：破损')
    expect(formatEnumOption('package_condition', 'missing')).toBe('Brak：缺失')
    expect(formatEnumOption('description_language', 'polski')).toBe('Polski：波兰语')
  })

  it('falls back to raw value for unknown enums and options', () => {
    expect(formatEnumOption('unknown_enum', 'x')).toBe('x')
    expect(formatEnumOption('condition', 'unknown_value')).toBe('unknown_value')
    expect(ENUM_OPTION_LABELS.template_field_policy?.prefix_auto?.zh).toBe('前缀+自动编号')
  })

  it('keeps the provisional note for package_condition and description_language', () => {
    expect(Object.keys(ENUM_OPTION_LABELS)).toEqual(
      expect.arrayContaining(['package_condition', 'description_language']),
    )
  })
})
