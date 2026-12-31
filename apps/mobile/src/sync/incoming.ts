import {
  ENTITY_LEVEL_FIELD,
  buildConflict,
  conflictsBlockSync,
  dedupeConflicts,
  mergeField,
} from '@allegro/core/web'
import type { ChangeLog, ConflictLog } from '@allegro/core/web'

import type { MobileDb } from '../db/sqlite'
import { logFieldChange } from '../repositories/changeLog'
import { countUnresolvedConflicts, persistConflict } from './conflicts'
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
} from './entities'
import { getSnapshotBase, hasLocalDivergence, setSnapshotBase } from './snapshots'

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

async function entitySnapshotOf(
  db: MobileDb,
  entityType: 'product' | 'asset',
  entityId: string,
): Promise<Record<string, unknown>> {
  const row = await readEntityRow(db, entityType, entityId)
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
 * 接收一批桌面变更：字段级三方合并、软删除实体级判定、冲突落库。
 * 与桌面 `incomingService.applyIncomingChanges` 同口径，只写本机数据（水位由 `runSync` 负责）。
 */
export async function applyIncomingChanges(
  db: MobileDb,
  changes: ChangeLog[],
  ctx: IncomingContext,
): Promise<IncomingBatchResult> {
  const now = ctx.now ?? new Date().toISOString()
  const applied: AppliedChange[] = []
  const conflicts: ConflictLog[] = []
  let accepted = 0
  let ignored = 0

  const applyRemoteValue = async (
    change: ChangeLog,
    value: unknown,
    entityType: 'product' | 'asset',
  ): Promise<void> => {
    const domainValue = change.field === 'category_params' ? canonicalizeSyncValue(value) : value
    const previous = await readEntityValue(db, entityType, change.entity_id, change.field)
    const changed = await applyEntityValue(db, entityType, change.entity_id, change.field, domainValue, now)
    if (changed) {
      await logFieldChange(db, {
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
    await setSnapshotBase(db, {
      entityType,
      entityId: change.entity_id,
      field: change.field,
      peerDeviceId: ctx.peerDeviceId,
      value: domainValue,
      now,
    })
  }

  const sorted = [...changes].sort((left, right) => left.seq - right.seq)
  for (const change of sorted) {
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
      const existing = await readEntityRow(db, 'product', change.entity_id)
      if (change.action === 'create') {
        const sygnatura = String((change.new_value as { sygnatura?: unknown } | null)?.sygnatura ?? '')
        if (existing) {
          ignored += 1
          continue
        }
        const owner = sygnatura.length > 0 ? await findProductBySygnatura(db, sygnatura) : null
        if (!owner && sygnatura.length > 0) {
          await insertEntityFromCreate(db, { entityId: change.entity_id, sygnatura, now })
          await logFieldChange(db, {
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
          applied.push({
            entity_type: 'product',
            entity_id: change.entity_id,
            field: ENTITY_LEVEL_FIELD,
            from: 'remote',
          })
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
            value: await entitySnapshotOf(db, 'product', change.entity_id),
            device_id: ctx.localDeviceId,
            seq:
              (
                await latestLocalLog(db, {
                  entityType: 'product',
                  entityId: change.entity_id,
                  field: ENTITY_LEVEL_FIELD,
                  deviceId: ctx.localDeviceId,
                })
              )?.seq ?? null,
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
    const row = await readEntityRow(db, entityType, change.entity_id)
    if (!row) {
      ignored += 1
      continue
    }

    const remoteValue = decodeRemoteValue(change.field, change.new_value)

    // 一方删除、另一方改其它字段 → 实体级冲突
    if (change.field !== 'deleted_at' && (await entityDeletedAt(db, entityType, change.entity_id)) !== null) {
      conflicts.push(
        buildConflict({
          entity_type: entityType,
          entity_id: change.entity_id,
          field: ENTITY_LEVEL_FIELD,
          base_value: null,
          local: {
            value: await entitySnapshotOf(db, entityType, change.entity_id),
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
      (await hasLocalDivergence(db, {
        entityType,
        entityId: change.entity_id,
        peerDeviceId: ctx.peerDeviceId,
        excludeField: 'deleted_at',
      }))
    ) {
      conflicts.push(
        buildConflict({
          entity_type: entityType,
          entity_id: change.entity_id,
          field: ENTITY_LEVEL_FIELD,
          base_value: null,
          local: {
            value: await entitySnapshotOf(db, entityType, change.entity_id),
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

    const snapshot = await getSnapshotBase(db, {
      entityType,
      entityId: change.entity_id,
      field: change.field,
      peerDeviceId: ctx.peerDeviceId,
    })

    // 首次无快照：base 视为对端未修改，远端单边合并
    if (!snapshot.found) {
      await applyRemoteValue(change, remoteValue, entityType)
      continue
    }

    const localLog = await latestLocalLog(db, {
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
        value: await readEntityValue(db, entityType, change.entity_id, change.field),
        device_id: ctx.localDeviceId,
        seq: localLog?.seq ?? null,
        changed_at: localLog?.changed_at ?? now,
        source: localLog?.source ?? 'mobile',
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
        await setSnapshotBase(db, {
          entityType,
          entityId: change.entity_id,
          field: change.field,
          peerDeviceId: ctx.peerDeviceId,
          value: await readEntityValue(db, entityType, change.entity_id, change.field),
          now,
        })
        ignored += 1
        continue
      }
      await applyRemoteValue(change, remoteValue, entityType)
      continue
    }
    conflicts.push(outcome.conflict)
  }

  const deduped = dedupeConflicts(conflicts)
  for (const conflict of deduped) await persistConflict(db, conflict)

  return {
    accepted,
    applied,
    conflicts: deduped,
    ignored,
    blocked: conflictsBlockSync(deduped) || (await countUnresolvedConflicts(db)) > 0,
  }
}
