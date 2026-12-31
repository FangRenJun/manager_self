import type { DatabaseSync } from 'node:sqlite'

import { applyResolutions, resolveConflict } from '@allegro/core'
import type { ConflictLog, ConflictResolution } from '@allegro/core'

import { logFieldChange } from '../services/logService'
import { ServiceError } from '../services/errors'
import { countUnresolvedConflicts, markConflictResolved, readConflict } from './conflictStore'
import {
  applyEntityValue,
  canonicalizeSyncValue,
  isSyncedEntityType,
  readEntityRow,
  readEntityValue,
} from './entitySync'
import { updatePeerState } from './peers'
import { setSnapshotBase } from './snapshotService'

export interface ResolveConflictInput {
  conflictId: string
  resolution: ConflictResolution
  manual_value?: unknown
  localDeviceId: string
  now?: string
}

export interface ResolveConflictOutcome {
  conflict: ConflictLog
  appliedFields: string[]
  unresolved: number
  unlocked: boolean
}

/**
 * 解决冲突：写 `conflict_logs` → 应用到实体（写 `source='desktop'` 日志）→ 更新快照 →
 * 未解决数归零时把该 peer 的 `blocked_by_conflict` 解封回 `idle`。
 */
export function resolveConflictAndApply(db: DatabaseSync, input: ResolveConflictInput): ResolveConflictOutcome {
  const now = input.now ?? new Date().toISOString()
  const current = readConflict(db, input.conflictId)
  if (!current) throw new ServiceError('ENTITY_NOT_FOUND', `冲突不存在：${input.conflictId}`)

  const unresolvedBefore = countUnresolvedConflicts(db)
  if (current.status === 'resolved') {
    return { conflict: current, appliedFields: [], unresolved: unresolvedBefore, unlocked: unresolvedBefore === 0 }
  }

  const resolved = resolveConflict(current, {
    resolution: input.resolution,
    manual_value: input.manual_value,
  })

  const appliedFields: string[] = []
  if (isSyncedEntityType(current.entity_type)) {
    const row = readEntityRow(db, current.entity_type, current.entity_id)
    if (row) {
      const entityType = current.entity_type
      const patches =
        current.field === '__entity__'
          ? applyResolutions({}, [resolved]).patches
          : applyResolutions(
              { [current.field]: readEntityValue(db, entityType, current.entity_id, current.field) },
              [resolved],
            ).patches

      for (const patch of patches) {
        const value = patch.field === 'category_params' ? canonicalizeSyncValue(patch.new_value) : patch.new_value
        const previous = readEntityValue(db, entityType, current.entity_id, patch.field)
        if (!applyEntityValue(db, entityType, current.entity_id, patch.field, value, now)) continue
        logFieldChange(db, {
          entity_type: entityType,
          entity_id: current.entity_id,
          field: patch.field,
          action: 'update',
          old_value: previous,
          new_value: patch.field === 'price' ? Math.round(Number(value) * 100) : value,
          device_id: input.localDeviceId,
          source: 'desktop',
          changed_at: now,
        })
        appliedFields.push(patch.field)

        if (current.field !== '__entity__') {
          setSnapshotBase(db, {
            entityType,
            entityId: current.entity_id,
            field: patch.field,
            peerDeviceId: current.remote_device_id,
            value,
            now,
          })
        }
      }
    }
  }

  markConflictResolved(db, { ...resolved, updated_at: now })
  const unresolved = countUnresolvedConflicts(db)
  if (unresolved === 0) {
    updatePeerState(db, current.remote_device_id, { sync_status: 'idle' }, now)
  }

  return {
    conflict: { ...resolved, updated_at: now },
    appliedFields,
    unresolved,
    unlocked: unresolved === 0,
  }
}
