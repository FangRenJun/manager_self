import { applyResolutions, resolveConflict } from '@allegro/core/web'
import type { ConflictLog, ConflictResolution } from '@allegro/core/web'

import type { MobileDb } from '../db/sqlite'
import { logFieldChange } from '../repositories/changeLog'
import { countUnresolvedConflicts, markConflictResolved, readConflict } from './conflicts'
import { applyEntityValue, canonicalizeSyncValue, isSyncedEntityType, readEntityRow, readEntityValue } from './entities'
import { updatePeerState } from './peerState'
import { setSnapshotBase } from './snapshots'

export interface ResolveMobileConflictInput {
  conflictId: string
  resolution: ConflictResolution
  manual_value?: unknown
  localDeviceId: string
  now?: string
}

export interface ResolveMobileConflictOutcome {
  conflict: ConflictLog
  appliedFields: string[]
  unresolved: number
  unlocked: boolean
}

/**
 * 解决冲突（移动端）：写 `conflict_logs` → 应用实体并写 `source='mobile'` 日志 → 更新快照 →
 * 未解决数归零时把该 peer 从 `blocked_by_conflict` 解封回 `idle`。已解决重复提交幂等。
 */
export async function resolveMobileConflict(
  db: MobileDb,
  input: ResolveMobileConflictInput,
): Promise<ResolveMobileConflictOutcome> {
  const now = input.now ?? new Date().toISOString()
  const current = await readConflict(db, input.conflictId)
  if (!current) throw new Error(`冲突不存在：${input.conflictId}`)

  const unresolvedBefore = await countUnresolvedConflicts(db)
  if (current.status === 'resolved') {
    return {
      conflict: current,
      appliedFields: [],
      unresolved: unresolvedBefore,
      unlocked: unresolvedBefore === 0,
    }
  }

  const resolved = resolveConflict(current, {
    resolution: input.resolution,
    manual_value: input.manual_value,
  })

  const appliedFields: string[] = []
  if (isSyncedEntityType(current.entity_type)) {
    const entityType = current.entity_type
    const row = await readEntityRow(db, entityType, current.entity_id)
    if (row) {
      const patches =
        current.field === '__entity__'
          ? applyResolutions({}, [resolved]).patches
          : applyResolutions(
              { [current.field]: await readEntityValue(db, entityType, current.entity_id, current.field) },
              [resolved],
            ).patches

      for (const patch of patches) {
        const value = patch.field === 'category_params' ? canonicalizeSyncValue(patch.new_value) : patch.new_value
        const previous = await readEntityValue(db, entityType, current.entity_id, patch.field)
        if (!(await applyEntityValue(db, entityType, current.entity_id, patch.field, value, now))) continue
        await logFieldChange(db, {
          entity_type: entityType,
          entity_id: current.entity_id,
          field: patch.field,
          action: 'update',
          old_value: previous,
          new_value: patch.field === 'price' ? Math.round(Number(value) * 100) : value,
          device_id: input.localDeviceId,
          source: 'mobile',
          changed_at: now,
        })
        appliedFields.push(patch.field)

        if (current.field !== '__entity__') {
          await setSnapshotBase(db, {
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

  await markConflictResolved(db, { ...resolved, updated_at: now })
  const unresolved = await countUnresolvedConflicts(db)
  if (unresolved === 0) {
    await updatePeerState(db, current.remote_device_id, { sync_status: 'idle' }, now)
  }

  return {
    conflict: { ...resolved, updated_at: now },
    appliedFields,
    unresolved,
    unlocked: unresolved === 0,
  }
}
