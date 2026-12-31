export const CHANGE_ENTITY_TYPES = [
  'product',
  'asset',
  'manufacturer_profile',
  'responsible_person_profile',
  'safety_info_template',
  'product_template',
] as const
export type ChangeEntityType = (typeof CHANGE_ENTITY_TYPES)[number]

export const CHANGE_ACTIONS = ['create', 'update', 'delete'] as const
export type ChangeAction = (typeof CHANGE_ACTIONS)[number]

export const CHANGE_SOURCES = ['desktop', 'mobile', 'import', 'pack', 'remote'] as const
export type ChangeSource = (typeof CHANGE_SOURCES)[number]

export const CONFLICT_STATUSES = ['unresolved', 'resolved'] as const
export type ConflictStatus = (typeof CONFLICT_STATUSES)[number]

export const CONFLICT_RESOLUTIONS = ['keep_local', 'keep_remote', 'manual'] as const
export type ConflictResolution = (typeof CONFLICT_RESOLUTIONS)[number]

export const SYNC_RUN_STATUSES = [
  'idle',
  'running',
  'blocked_by_conflict',
  'success',
  'failed',
] as const
export type SyncRunStatus = (typeof SYNC_RUN_STATUSES)[number]
