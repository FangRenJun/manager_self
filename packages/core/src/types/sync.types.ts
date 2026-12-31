import type {
  ChangeEntityType,
  ConflictResolution,
  ConflictStatus,
  SyncRunStatus,
} from '../enums'

export interface SyncState {
  peer_device_id: string
  peer_name: string
  peer_token: string | null
  last_sent_seq: number
  last_received_seq: number
  last_sync_at: string | null
  sync_status: SyncRunStatus
  updated_at: string
}

export interface ConflictLog {
  conflict_id: string
  entity_type: ChangeEntityType
  entity_id: string
  field: string
  base_value: unknown
  local_value: unknown
  remote_value: unknown
  local_changed_at: string | null
  remote_changed_at: string | null
  local_device_id: string
  remote_device_id: string
  local_seq: number | null
  remote_seq: number | null
  status: ConflictStatus
  resolution: ConflictResolution | null
  resolved_value: unknown
  resolved_at: string | null
  created_at: string
  updated_at: string
}
