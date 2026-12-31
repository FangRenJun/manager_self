/** GPSR 结构化安全信息：存 `products.safety_info` 的 JSON 字符串，零 DDL 变更；兼容旧的纯文本值。 */

export interface GpsrResponsiblePerson {
  name: string
  address: string
  email: string
  phone: string
}

export interface GpsrStructured {
  kind: 'gpsr'
  responsible_person: GpsrResponsiblePerson
  declarations: Record<string, boolean>
}

export const GPSR_DECLARATIONS: Array<{ key: string; label: string }> = [
  { key: 'gpsr_compliant', label: '产品符合 GPSR 安全要求' },
  { key: 'instructions_provided', label: '已随附波兰语安全使用说明' },
  { key: 'manufacturer_identified', label: '已标明制造商/进口商信息' },
]

export type SafetyInfoParsed =
  | { mode: 'empty' }
  | { mode: 'plain'; plain: string }
  | { mode: 'structured'; structured: GpsrStructured }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 解析 `safety_info`：JSON + `kind='gpsr'` 视为结构化，其余一律按纯文本。 */
export function parseSafetyInfo(value: string | null | undefined): SafetyInfoParsed {
  const text = value ?? ''
  if (text.trim().length === 0) return { mode: 'empty' }
  try {
    const parsed: unknown = JSON.parse(text)
    if (isRecord(parsed) && parsed.kind === 'gpsr' && isRecord(parsed.responsible_person)) {
      const person = parsed.responsible_person
      const declarations: Record<string, boolean> = {}
      if (isRecord(parsed.declarations)) {
        for (const [key, enabled] of Object.entries(parsed.declarations)) {
          if (enabled === true) declarations[key] = true
        }
      }
      return {
        mode: 'structured',
        structured: {
          kind: 'gpsr',
          responsible_person: {
            name: String(person.name ?? ''),
            address: String(person.address ?? ''),
            email: String(person.email ?? ''),
            phone: String(person.phone ?? ''),
          },
          declarations,
        },
      }
    }
  } catch {
    // 非 JSON → 纯文本
  }
  return { mode: 'plain', plain: text }
}

/** 序列化为 `safety_info`；四个字段与声明全空时返回 null，避免写空 JSON。 */
export function buildSafetyInfo(structured: GpsrStructured): string | null {
  const person = structured.responsible_person
  const hasPerson = Object.values(person).some((value) => value.trim().length > 0)
  const hasDeclaration = Object.values(structured.declarations).some((value) => value === true)
  if (!hasPerson && !hasDeclaration) return null
  return JSON.stringify({
    kind: 'gpsr',
    responsible_person: {
      name: person.name.trim(),
      address: person.address.trim(),
      email: person.email.trim(),
      phone: person.phone.trim(),
    },
    declarations: Object.fromEntries(Object.entries(structured.declarations).filter(([, enabled]) => enabled === true)),
  })
}

/** 详情/变更记录里的可读文本（纯文本原样返回）。 */
export function describeSafetyInfo(value: string | null | undefined): string {
  const parsed = parseSafetyInfo(value)
  if (parsed.mode === 'empty') return '—'
  if (parsed.mode === 'plain') return parsed.plain
  const person = parsed.structured.responsible_person
  const parts = [
    person.name ? `负责人：${person.name}` : '',
    person.address ? `地址：${person.address}` : '',
    person.email ? `邮箱：${person.email}` : '',
    person.phone ? `电话：${person.phone}` : '',
  ].filter(Boolean)
  const labels = GPSR_DECLARATIONS.filter((item) => parsed.structured.declarations[item.key]).map((item) => item.label)
  if (labels.length > 0) parts.push(`声明：${labels.join('、')}`)
  return parts.length > 0 ? parts.join('；') : '—'
}
