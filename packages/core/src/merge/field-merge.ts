import type { ChangeEntityType, ChangeSource } from '../enums'
import type { ConflictLog, FieldMergeOutcome } from '../types'
import { priceToMinor } from '../validation/price'
import { buildConflict } from './conflict'

export interface MergeSide {
  value: unknown
  device_id: string
  seq: number | null
  changed_at: string
  source: ChangeSource
}

export interface MergeFieldInput {
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base: unknown
  local: MergeSide | null
  remote: MergeSide | null
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** `null` 与空串归一化为 `null`；`multi_enum` 按集合比较；`price` 用 `price_minor` 整数。 */
export function normalizeMergeValue(field: string, value: unknown): unknown {
  if (value === undefined || value === '') return null
  if (field === 'price' && typeof value === 'number') return priceToMinor(value)
  if (Array.isArray(value)) return [...new Set(value.map((item) => String(item)))].sort()
  return value
}

export function sameMergeValue(field: string, a: unknown, b: unknown): boolean {
  return stableStringify(normalizeMergeValue(field, a)) === stableStringify(normalizeMergeValue(field, b))
}

/** 三方合并：仅一侧相对 base 变化时取该侧；两侧异值才写冲突。 */
export function mergeField(input: MergeFieldInput): FieldMergeOutcome {
  const { local, remote, field, base } = input

  if (!local && !remote) return { kind: 'noop' }
  if (local && !remote && sameMergeValue(field, base, local.value)) return { kind: 'noop' }
  if (!local && remote && sameMergeValue(field, base, remote.value)) return { kind: 'noop' }
  if (local && remote && sameMergeValue(field, local.value, remote.value)) {
    return { kind: 'apply', value: local.value, reason: 'same_value' }
  }
  if (!remote && local) return { kind: 'apply', value: local.value, reason: 'local_only' }
  if (!local && remote) return { kind: 'apply', value: remote.value, reason: 'remote_only' }

  const localSide = local as MergeSide
  const remoteSide = remote as MergeSide

  if (sameMergeValue(field, base, localSide.value)) {
    return { kind: 'apply', value: remoteSide.value, reason: 'remote_only' }
  }
  if (sameMergeValue(field, base, remoteSide.value)) {
    return { kind: 'apply', value: localSide.value, reason: 'local_only' }
  }

  const conflict: ConflictLog = buildConflict({
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    field,
    base_value: base,
    local: localSide,
    remote: remoteSide,
  })
  return { kind: 'conflict', conflict }
}
