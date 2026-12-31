import type { ConflictResolution } from '../enums'
import { ENTITY_LEVEL_FIELD } from '../constants'
import type { ConflictLog, FieldPatch, ValidationResult } from '../types'
import { makeIssue, toResult } from '../validation/issue'
import { sameMergeValue } from './field-merge'

export interface ResolutionResult {
  entity: Record<string, unknown>
  patches: FieldPatch[]
  pending: ConflictLog[]
}

export function resolveConflict(
  conflict: ConflictLog,
  choice: { resolution: ConflictResolution; manual_value?: unknown },
): ConflictLog {
  let resolvedValue: unknown
  if (choice.resolution === 'keep_local') {
    resolvedValue = conflict.local_value
  } else if (choice.resolution === 'keep_remote') {
    resolvedValue = conflict.remote_value
  } else {
    if (choice.manual_value === undefined) {
      throw new Error('manual 解决方式必须提供 manual_value')
    }
    resolvedValue = choice.manual_value
  }

  const now = new Date().toISOString()
  return {
    ...conflict,
    status: 'resolved',
    resolution: choice.resolution,
    resolved_value: resolvedValue ?? null,
    resolved_at: now,
    updated_at: now,
  }
}

/** 幂等：已解决冲突重复应用时，值未变化则不产出 patch。 */
export function applyResolutions(
  entity: Record<string, unknown>,
  conflicts: ConflictLog[],
): ResolutionResult {
  let merged: Record<string, unknown> = { ...entity }
  const patches: FieldPatch[] = []
  const pending = conflicts.filter((conflict) => conflict.status === 'unresolved')

  for (const conflict of conflicts) {
    if (conflict.status !== 'resolved') continue
    const value = conflict.resolved_value

    if (conflict.field === ENTITY_LEVEL_FIELD) {
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        merged = { ...merged, ...(value as Record<string, unknown>) }
      }
      continue
    }

    const base = merged[conflict.field]
    if (sameMergeValue(conflict.field, base, value)) continue
    merged[conflict.field] = value
    patches.push({
      entity_type: conflict.entity_type,
      entity_id: conflict.entity_id,
      field: conflict.field,
      base_value: base,
      new_value: value,
      device_id: conflict.local_device_id,
      seq: null,
      source: 'desktop',
      changed_at: conflict.resolved_at ?? conflict.updated_at,
    })
  }

  return { entity: merged, patches, pending }
}

export function assertSyncCompletable(conflicts: ConflictLog[]): ValidationResult {
  if (!conflicts.some((conflict) => conflict.status === 'unresolved')) return toResult([])
  return toResult([
    makeIssue('SYNC_BLOCKED_BY_CONFLICT', '存在未解决冲突，同步不得标记完成', {
      field: 'conflicts',
    }),
  ])
}
