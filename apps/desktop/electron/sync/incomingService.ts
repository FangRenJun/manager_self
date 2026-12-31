import type { DatabaseSync } from 'node:sqlite'

import {
  ENTITY_LEVEL_FIELD,
  buildConflict,
  conflictsBlockSync,
  dedupeConflicts,
  mergeField,
} from '@allegro/core'
import type { ChangeLog, ConflictLog } from '@allegro/core'

import { logFieldChange } from '../services/logService'
import { countUnresolvedConflicts, persistConflict } from './conflictStore'
import {
  applyEntityValue,
  canonicalizeSyncValue,
  entityDeletedAt,
  findProductBySygnatura,
  hasSyncField,
  insertEntityFromCreate,
  isSyncedEntityType,
  latestLocalLog,
  readEntityRow,
  readEntityValue,
} from './entitySync'
import { getSnapshotBase, hasLocalDivergence, setSnapshotBase } from './snapshotService'

export interface AppliedChange {
  entity_type: ChangeLog['entity_type']
  entity_id: string
  field: string
  from: 'remote'
}

export interface IncomingBatchResult {
  accepted: number
  applied: AppliedChange[]
  conflicts: ConflictLog[]
  ignored: number
  blocked: boolean
}

export interface IncomingContext {
  localDeviceId: string
  peerDeviceId: string
  now?: string
}

/** 远端传入的价格是 `price_minor` 整数，比较与落库统一换成 PLN 领域值。 */
function decodeRemoteValue(field: string, value: unknown): unknown {
  if (field === 'price') return typeof value === 'number' ? value / 100 : null
  if (field === 'category_params' || field === 'listing_settings') return canonicalizeSyncValue(value ?? null)
  return value ?? null
}

function logValueOf(field: string, value: unknown): unknown {
  if (field === 'price') return value === null ? null : Math.round(Number(value) * 100)
  return value
}

function entitySnapshotOf(
  db: DatabaseSync,
  entityType: 'product' | 'asset',
  entityId: string,
): Record<string, unknown> {
  const row = readEntityRow(db, entityType, entityId)
  if (!row) return {}
  return {
    deleted_at: (row.deleted_at as string | null) ?? null,
    ...(entityType === 'product' ? { sygnatura: String(row.sygnatura) } : {}),
  }
}

function isEcho(change: ChangeLog, localDeviceId: string): boolean {
  return change.source === 'remote' || change.device_id === localDeviceId
}

/**
 * 接收一批远端变更：字段级三方合并、软删除实体级判定、冲突落库。
 * 只写本机数据，不更新水位与 peer 状态（由服务层负责）。
 */
export function applyIncomingChanges(db: DatabaseSync, changes: ChangeLog[], ctx: IncomingContext): IncomingBatchResult {
  const now = ctx.now ?? new Date().toISOString()
  const applied: AppliedChange[] = []
  const conflicts: ConflictLog[] = []
  let accepted = 0
  let ignored = 0

  const applyRemoteValue = (
    change: ChangeLog,
    value: unknown,
    entityType: 'product' | 'asset',
  ): void => {
    const domainValue = change.field === 'category_params' ? canonicalizeSyncValue(value) : value
    const previous = readEntityValue(db, entityType, change.entity_id, change.field)
    const changed = applyEntityValue(db, entityType, change.entity_id, change.field, domainValue, now)
    if (changed) {
      logFieldChange(db, {
        entity_type: entityType,
        entity_id: change.entity_id,
        field: change.field,
        action: 'update',
        old_value: previous,
        new_value: logValueOf(change.field, domainValue),
        device_id: ctx.localDeviceId,
        source: 'remote',
        changed_at: change.changed_at,
      })
      applied.push({ entity_type: entityType, entity_id: change.entity_id, field: change.field, from: 'remote' })
    }
    setSnapshotBase(db, {
      entityType,
      entityId: change.entity_id,
      field: change.field,
      peerDeviceId: ctx.peerDeviceId,
      value: domainValue,
      now,
    })
  }

  for (const change of [...changes].sort((a, b) => a.seq - b.seq)) {
    if (isEcho(change, ctx.localDeviceId)) {
      ignored += 1
      continue
    }
    accepted += 1

    if (change.field === ENTITY_LEVEL_FIELD) {
      if (change.entity_type !== 'product') {
        ignored += 1
        continue
      }
      const existing = readEntityRow(db, 'product', change.entity_id)
      if (change.action === 'create') {
        const sygnatura = String((change.new_value as { sygnatura?: unknown } | null)?.sygnatura ?? '')
        if (existing) {
          ignored += 1
          continue
        }
        const owner = sygnatura.length > 0 ? findProductBySygnatura(db, sygnatura) : null
        if (!owner && sygnatura.length > 0) {
          insertEntityFromCreate(db, { entityId: change.entity_id, sygnatura, now })
          logFieldChange(db, {
            entity_type: 'product',
            entity_id: change.entity_id,
            field: ENTITY_LEVEL_FIELD,
            action: 'create',
            old_value: null,
            new_value: change.new_value,
            device_id: ctx.localDeviceId,
            source: 'remote',
            changed_at: change.changed_at,
          })
          applied.push({ entity_type: 'product', entity_id: change.entity_id, field: ENTITY_LEVEL_FIELD, from: 'remote' })
          continue
        }
        conflicts.push(
          buildConflict({
            entity_type: 'product',
            entity_id: change.entity_id,
            field: ENTITY_LEVEL_FIELD,
            base_value: null,
            local: {
              value: owner ? { sygnatura, product_id: owner.product_id } : { sygnatura: '' },
              device_id: ctx.localDeviceId,
              seq: null,
              changed_at: now,
            },
            remote: {
              value: change.new_value,
              device_id: change.device_id,
              seq: change.seq,
              changed_at: change.changed_at,
            },
          }),
        )
        continue
      }

      conflicts.push(
        buildConflict({
          entity_type: 'product',
          entity_id: change.entity_id,
          field: ENTITY_LEVEL_FIELD,
          base_value: null,
          local: {
            value: entitySnapshotOf(db, 'product', change.entity_id),
            device_id: ctx.localDeviceId,
            seq: latestLocalLog(db, {
              entityType: 'product',
              entityId: change.entity_id,
              field: ENTITY_LEVEL_FIELD,
              deviceId: ctx.localDeviceId,
            })?.seq ?? null,
            changed_at: now,
          },
          remote: {
            value: change.new_value,
            device_id: change.device_id,
            seq: change.seq,
            changed_at: change.changed_at,
          },
        }),
      )
      continue
    }

    if (!isSyncedEntityType(change.entity_type) || !hasSyncField(change.entity_type, change.field)) {
      ignored += 1
      continue
    }

    const entityType = change.entity_type
    const row = readEntityRow(db, entityType, change.entity_id)
    if (!row) {
      ignored += 1
      continue
    }

    const remoteValue = decodeRemoteValue(change.field, change.new_value)

    // 一方删除、另一方改其它字段 → 实体级冲突
    if (change.field !== 'deleted_at' && entityDeletedAt(db, entityType, change.entity_id) !== null) {
      conflicts.push(
        buildConflict({
          entity_type: entityType,
          entity_id: change.entity_id,
          field: ENTITY_LEVEL_FIELD,
          base_value: null,
          local: {
            value: entitySnapshotOf(db, entityType, change.entity_id),
            device_id: ctx.localDeviceId,
            seq: null,
            changed_at: now,
          },
          remote: {
            value: { field: change.field, value: change.new_value },
            device_id: change.device_id,
            seq: change.seq,
            changed_at: change.changed_at,
          },
        }),
      )
      continue
    }

    // 远端删除 vs 本机其它字段已改 → 实体级冲突
    if (
      change.field === 'deleted_at' &&
      remoteValue !== null &&
      hasLocalDivergence(db, {
        entityType,
        entityId: change.entity_id,
        peerDeviceId: ctx.peerDeviceId,
        excludeField: 'deleted_at',
      })
    ) {
      conflicts.push(
        buildConflict({
          entity_type: entityType,
          entity_id: change.entity_id,
          field: ENTITY_LEVEL_FIELD,
          base_value: null,
          local: {
            value: entitySnapshotOf(db, entityType, change.entity_id),
            device_id: ctx.localDeviceId,
            seq: null,
            changed_at: now,
          },
          remote: {
            value: { deleted_at: remoteValue },
            device_id: change.device_id,
            seq: change.seq,
            changed_at: change.changed_at,
          },
        }),
      )
      continue
    }

    const snapshot = getSnapshotBase(db, {
      entityType,
      entityId: change.entity_id,
      field: change.field,
      peerDeviceId: ctx.peerDeviceId,
    })

    // 首次无快照：base 视为对端未修改，远端单边合并
    if (!snapshot.found) {
      applyRemoteValue(change, remoteValue, entityType)
      continue
    }

    const localLog = latestLocalLog(db, {
      entityType,
      entityId: change.entity_id,
      field: change.field,
      deviceId: ctx.localDeviceId,
    })
    const outcome = mergeField({
      entity_type: entityType,
      entity_id: change.entity_id,
      field: change.field,
      base: snapshot.value,
      local: {
        value: readEntityValue(db, entityType, change.entity_id, change.field),
        device_id: ctx.localDeviceId,
        seq: localLog?.seq ?? null,
        changed_at: localLog?.changed_at ?? now,
        source: localLog?.source ?? 'desktop',
      },
      remote: {
        value: remoteValue,
        device_id: change.device_id,
        seq: change.seq,
        changed_at: change.changed_at,
        source: change.source,
      },
    })

    if (outcome.kind === 'noop') {
      ignored += 1
      continue
    }
    if (outcome.kind === 'apply') {
      if (outcome.reason === 'local_only') {
        // 本机已是最新：只把共识基线推进到本地值，不再写实体
        setSnapshotBase(db, {
          entityType,
          entityId: change.entity_id,
          field: change.field,
          peerDeviceId: ctx.peerDeviceId,
          value: readEntityValue(db, entityType, change.entity_id, change.field),
          now,
        })
        ignored += 1
        continue
      }
      applyRemoteValue(change, remoteValue, entityType)
      continue
    }
    conflicts.push(outcome.conflict)
  }

  const deduped = dedupeConflicts(conflicts)
  for (const conflict of deduped) persistConflict(db, conflict)

  return {
    accepted,
    applied,
    conflicts: deduped,
    ignored,
    blocked: conflictsBlockSync(deduped) || countUnresolvedConflicts(db) > 0,
  }
}
