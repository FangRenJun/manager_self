export const TABLE_NAMES = {
  manufacturerProfiles: 'manufacturer_profiles',
  responsiblePersonProfiles: 'responsible_person_profiles',
  safetyInfoTemplates: 'safety_info_templates',
  categoryParamDefs: 'category_param_defs',
  productTemplates: 'product_templates',
  products: 'products',
  assets: 'assets',
  codeCounters: 'code_counters',
  changeLogs: 'change_logs',
  entityFieldSnapshots: 'entity_field_snapshots',
  conflictLogs: 'conflict_logs',
  syncState: 'sync_state',
  changeLogPeerState: 'change_log_peer_state',
  exportJobs: 'export_jobs',
  importMappings: 'import_mappings',
  appSettings: 'app_settings',
} as const

export type TableName = (typeof TABLE_NAMES)[keyof typeof TABLE_NAMES]

export const ALL_TABLE_NAMES: readonly TableName[] = Object.values(TABLE_NAMES)

export const SCHEMA_SQL_FILE = 'schema.sql'
export const INIT_MIGRATION_FILE = 'migrations/0001_init.sql'
