import type { ChangeAction, ChangeEntityType, ChangeSource } from '../enums'
import type { ConflictLog } from './sync.types'

export interface ChangeLog {
  change_id: string
  seq: number
  device_id: string
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  action: ChangeAction
  old_value: unknown
  new_value: unknown
  source: ChangeSource
  changed_at: string
}

export interface ChangeLogPeerState {
  change_id: string
  peer_device_id: string
  synced: boolean
  updated_at: string
}

export interface FieldPatch<T = unknown> {
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base_value: T
  new_value: T
  device_id: string
  seq: number | null
  source: ChangeSource
  changed_at: string
}

export type FieldMergeOutcome =
  | { kind: 'noop' }
  | { kind: 'apply'; value: unknown; reason: 'local_only' | 'remote_only' | 'same_value' }
  | { kind: 'conflict'; conflict: ConflictLog }
