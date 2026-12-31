import { ENTITY_LEVEL_FIELD } from '../constants'
import type { ChangeEntityType, ChangeSource } from '../enums'
import type { ChangeLog, ConflictLog, FieldPatch } from '../types'
import { buildConflict } from './conflict'
import { mergeField, normalizeMergeValue, sameMergeValue } from './field-merge'

export interface MergeEntityInput {
  entity_type: ChangeEntityType
  entity_id: string
  base: Record<string, unknown> | null
  localChanges: FieldPatch[]
  remoteChanges: FieldPatch[]
  localDeviceId: string
  remoteDeviceId: string
}

export interface EntityMergeResult {
  merged: Record<string, unknown>
  applied: Array<{ field: string; value: unknown; from: 'local' | 'remote' }>
  conflicts: ConflictLog[]
  blocked: boolean
}

function latestByField(patches: FieldPatch[]): Map<string, FieldPatch> {
  const map = new Map<string, FieldPatch>()
  for (const patch of patches) map.set(patch.field, patch)
  return map
}

function sideOf(patch: FieldPatch | undefined) {
  if (!patch) return null
  return {
    value: patch.new_value,
    device_id: patch.device_id,
    seq: patch.seq,
    changed_at: patch.changed_at,
    source: patch.source,
  }
}

function changedFieldsAgainstBase(
  patches: Map<string, FieldPatch>,
  base: Record<string, unknown> | null,
): string[] {
  return [...patches.keys()].filter((field) => {
    const patch = patches.get(field)
    return patch ? !sameMergeValue(field, base?.[field] ?? null, patch.new_value) : false
  })
}

export function mergeEntity(input: MergeEntityInput): EntityMergeResult {
  const merged: Record<string, unknown> = { ...(input.base ?? {}) }
  const applied: EntityMergeResult['applied'] = []
  const conflicts: ConflictLog[] = []

  const localByField = latestByField(input.localChanges)
  const remoteByField = latestByField(input.remoteChanges)

  const localDeleted = !sameMergeValue('deleted_at', null, localByField.get('deleted_at')?.new_value ?? null)
    && localByField.has('deleted_at')
  const remoteDeleted = !sameMergeValue('deleted_at', null, remoteByField.get('deleted_at')?.new_value ?? null)
    && remoteByField.has('deleted_at')
  const localOther = changedFieldsAgainstBase(localByField, input.base).filter(
    (field) => field !== 'deleted_at',
  )
  const remoteOther = changedFieldsAgainstBase(remoteByField, input.base).filter(
    (field) => field !== 'deleted_at',
  )

  if ((localDeleted && remoteOther.length > 0) || (remoteDeleted && localOther.length > 0)) {
    conflicts.push(
      buildConflict({
        entity_type: input.entity_type,
        entity_id: input.entity_id,
        field: ENTITY_LEVEL_FIELD,
        base_value: input.base,
        local: {
          value: { deleted_at: localByField.get('deleted_at')?.new_value ?? null, fields: localOther },
          device_id: input.localDeviceId,
          seq: localByField.get('deleted_at')?.seq ?? null,
          changed_at: localByField.get('deleted_at')?.changed_at ?? '',
        },
        remote: {
          value: { deleted_at: remoteByField.get('deleted_at')?.new_value ?? null, fields: remoteOther },
          device_id: input.remoteDeviceId,
          seq: remoteByField.get('deleted_at')?.seq ?? null,
          changed_at: remoteByField.get('deleted_at')?.changed_at ?? '',
        },
      }),
    )
  }

  const fields = new Set<string>([...localByField.keys(), ...remoteByField.keys()])
  for (const field of fields) {
    const outcome = mergeField({
      entity_type: input.entity_type,
      entity_id: input.entity_id,
      field,
      base: input.base?.[field] ?? null,
      local: sideOf(localByField.get(field)),
      remote: sideOf(remoteByField.get(field)),
    })

    if (outcome.kind === 'noop') continue
    if (outcome.kind === 'apply') {
      merged[field] = outcome.value
      if (outcome.reason !== 'same_value') {
        applied.push({
          field,
          value: outcome.value,
          from: outcome.reason === 'local_only' ? 'local' : 'remote',
        })
      }
      continue
    }
    conflicts.push(outcome.conflict)
  }

  return {
    merged,
    applied,
    conflicts,
    blocked: conflicts.some((conflict) => conflict.status === 'unresolved'),
  }
}

/** 新建商品的实体级日志：`field='__entity__'`、`action='create'`、`old_value=null`、`new_value={ sygnatura }`。 */
export function buildEntityCreateLog(input: {
  entity_type: 'product'
  entity_id: string
  sygnatura: string
  device_id: string
  seq: number
  source: ChangeSource
  changed_at: string
}): ChangeLog {
  return {
    change_id: `${input.device_id}:${input.seq}`,
    seq: input.seq,
    device_id: input.device_id,
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    field: ENTITY_LEVEL_FIELD,
    action: 'create',
    old_value: null,
    new_value: { sygnatura: input.sygnatura },
    source: input.source,
    changed_at: input.changed_at,
  }
}

/** 推送/拉取都排除 `source='remote'`，避免回声。 */
export function filterPushableLogs(logs: ChangeLog[]): ChangeLog[] {
  return logs.filter((log) => log.source !== 'remote')
}

export { normalizeMergeValue }
