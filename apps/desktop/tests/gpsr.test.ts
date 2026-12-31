import { describe, expect, it } from 'vitest'

import { buildSafetyInfo, describeSafetyInfo, parseSafetyInfo } from '../src/util/gpsr'

describe('gpsr safety_info 序列化', () => {
  it('空值返回 empty', () => {
    expect(parseSafetyInfo(null).mode).toBe('empty')
    expect(parseSafetyInfo('   ').mode).toBe('empty')
  })

  it('旧纯文本按 plain 处理', () => {
    const parsed = parseSafetyInfo('Produkt bezpieczny, instrukcja w opakowaniu')
    expect(parsed.mode).toBe('plain')
    if (parsed.mode === 'plain') expect(parsed.plain).toContain('instrukcja')
  })

  it('普通 JSON 但不是 gpsr 形态时仍按 plain', () => {
    expect(parseSafetyInfo(JSON.stringify({ foo: 'bar' })).mode).toBe('plain')
  })

  it('结构化往返：只保留 true 声明，字段 trim', () => {
    const text = buildSafetyInfo({
      kind: 'gpsr',
      responsible_person: { name: ' Jan Kowalski ', address: 'ul. Testowa 1', email: 'a@b.pl', phone: '' },
      declarations: { gpsr_compliant: true, instructions_provided: false },
    })
    expect(text).toBeTypeOf('string')
    const parsed = parseSafetyInfo(text)
    expect(parsed.mode).toBe('structured')
    if (parsed.mode === 'structured') {
      expect(parsed.structured.responsible_person.name).toBe('Jan Kowalski')
      expect(parsed.structured.declarations).toEqual({ gpsr_compliant: true })
    }
  })

  it('全空时序列化为 null', () => {
    expect(
      buildSafetyInfo({
        kind: 'gpsr',
        responsible_person: { name: '', address: '', email: '', phone: '' },
        declarations: {},
      }),
    ).toBeNull()
  })

  it('describe 结构化输出可读文本，纯文本原样返回', () => {
    const text = buildSafetyInfo({
      kind: 'gpsr',
      responsible_person: { name: 'Jan', address: '', email: '', phone: '123' },
      declarations: { gpsr_compliant: true },
    })
    const described = describeSafetyInfo(text)
    expect(described).toContain('负责人：Jan')
    expect(described).toContain('电话：123')
    expect(described).toContain('产品符合 GPSR 安全要求')
    expect(describeSafetyInfo('czysty tekst')).toBe('czysty tekst')
    expect(describeSafetyInfo(null)).toBe('—')
  })
})
