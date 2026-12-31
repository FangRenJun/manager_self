import { ulid } from 'ulid'

import type { ChangeEntityType } from '../enums'
import type { ConflictLog } from '../types'

export interface BuildConflictInput {
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base_value: unknown
  local: { value: unknown; device_id: string; seq: number | null; changed_at: string }
  remote: { value: unknown; device_id: string; seq: number | null; changed_at: string }
}

export function buildConflict(input: BuildConflictInput): ConflictLog {
  const now = new Date().toISOString()
  return {
    conflict_id: ulid(),
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    field: input.field,
    base_value: input.base_value,
    local_value: input.local.value,
    remote_value: input.remote.value,
    local_changed_at: input.local.changed_at,
    remote_changed_at: input.remote.changed_at,
    local_device_id: input.local.device_id,
    remote_device_id: input.remote.device_id,
    local_seq: input.local.seq,
    remote_seq: input.remote.seq,
    status: 'unresolved',
    resolution: null,
    resolved_value: null,
    resolved_at: null,
    created_at: now,
    updated_at: now,
  }
}

function conflictKey(conflict: ConflictLog): string {
  return `${conflict.entity_type}\u0000${conflict.entity_id}\u0000${conflict.field}`
}

/** 同键只保留一条 `unresolved`；历史 `resolved` 全部保留。 */
export function dedupeConflicts(conflicts: ConflictLog[]): ConflictLog[] {
  const seenUnresolved = new Set<string>()
  const result: ConflictLog[] = []
  for (const conflict of conflicts) {
    const key = conflictKey(conflict)
    if (conflict.status === 'unresolved') {
      if (seenUnresolved.has(key)) continue
      seenUnresolved.add(key)
    }
    result.push(conflict)
  }
  return result
}

export function conflictsBlockSync(conflicts: ConflictLog[]): boolean {
  return conflicts.some((conflict) => conflict.status === 'unresolved')
}
