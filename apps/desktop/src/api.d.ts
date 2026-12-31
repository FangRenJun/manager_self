import type {
  Asset,
  CategoryParams,
  ChangeLog,
  ExportJob,
  Product,
  ProductCreateInput,
  ProductStatus,
  ProductTemplate,
  TemplateFieldPolicy,
  TemplateMatchRules,
  TemplateType,
  ValidationIssue,
} from '@allegro/core'

export type CsvEncoding = 'utf-8' | 'utf-8-bom'
export type CsvDelimiter = ',' | ';'

export interface CsvInspectResult {
  file_path: string
  encoding: CsvEncoding
  delimiter: CsvDelimiter
  headers: string[]
  header_signature: string[]
  sample_rows: string[][]
  total_rows: number
}

export interface ImportPreviewRow {
  row: number
  sygnatura: string
  name: string
  status: 'ok' | 'error' | 'duplicate' | 'conflict'
  issues: ValidationIssue[]
}

export interface ImportPreviewResult {
  total: number
  preview_rows: ImportPreviewRow[]
  error_count: number
  duplicate_count: number
  conflict_count: number
}

export interface ImportRowIssue {
  row: number
  csv_column: string
  field?: string | null
  code: string
  message: string
  raw_value?: string
}

export interface ImportCommitResult {
  created: number
  failed: number
  errors: ImportRowIssue[]
}

export interface ImportMappingRecord {
  mapping_id: string
  name: string
  encoding: CsvEncoding
  delimiter: CsvDelimiter
  header_signature: string[]
  field_map: Record<string, string>
  created_at: string
  updated_at: string
}

export interface ImportSourceInput {
  filePath: string
  delimiter?: CsvDelimiter
  fieldMap: Record<string, string>
  applyTemplateId?: string | null
}

export interface ExportColumn {
  key: string
  label: string
  source: 'fixed' | 'category_param'
}

export interface ExportPreviewRow {
  product_id: string
  sygnatura: string
  name: string
  product_status: ProductStatus
  blocked: boolean
  values: Record<string, string>
}

export interface ExportBlockedItem {
  product_id: string
  sygnatura: string
  issues: ValidationIssue[]
}

export interface ExportPreviewResult {
  selected_count: number
  can_export: boolean
  columns: ExportColumn[]
  rows: ExportPreviewRow[]
  warnings_count: number
  warnings: ValidationIssue[]
  blocked: ExportBlockedItem[]
  issues: ValidationIssue[]
}

export type ExportJobRecord = ExportJob

export interface PackExportResult {
  job_id: string
  file_path: string
  file_name: string
  size: number
  sha256: string
  record_count: number
  asset_count: number
  skipped_url_assets: number
  includes_assets: boolean
  export_type: 'full'
}

export interface PackManifestView {
  format: 'allegro-pack'
  pack_version: number
  export_type: 'full' | 'changes'
  base_last_seq: number
  record_count: number
  includes_assets: boolean
  created_at: string
  device_id: string
  app_version: string
  checksum_algorithm: 'sha256'
  checksum: string
}

export interface PackImportIssue {
  code: string
  message: string
}

export interface PackImportRow {
  entity_type: 'product' | 'asset'
  entity_id: string
  key: string
  name: string
  action: 'create' | 'update' | 'conflict' | 'skip'
  fields: string[]
  reason?: string
}

export interface PackImportPreview {
  file_name: string
  manifest: PackManifestView | null
  checksum_ok: boolean
  payload_ok: boolean
  counts: { create: number; update: number; conflict: number; skip: number; warnings: number }
  rows: PackImportRow[]
  assets: { total: number; in_pack: number; url_only: number }
  missing_profiles: { manufacturer: string[]; responsible: string[]; safety_info: string[] }
  errors: PackImportIssue[]
  warnings: string[]
}

export interface PackImportApplyResult {
  file_name: string
  manifest: PackManifestView
  counts: { create: number; update: number; conflict: number; skip: number; warnings: number }
  applied_fields: number
  written_asset_files: number
  conflicts: ConflictLog[]
  blocked: boolean
}

export interface SyncIdentity {
  device_id: string
  device_name: string
  created_at: string
}

export interface SyncPairToken {
  token: string
  expires_at: string
  used_at: string | null
  created_at: string
}

export type SyncRunStatus = 'idle' | 'running' | 'blocked_by_conflict' | 'success' | 'failed'

export interface SyncPeer {
  peer_device_id: string
  peer_name: string
  last_sent_seq: number
  last_received_seq: number
  last_sync_at: string | null
  sync_status: SyncRunStatus
}

export interface SyncOverviewServer {
  port: number | null
  lan_ip: string
  url: string
  qr_data_url: string
}

export interface SyncOverview {
  identity: SyncIdentity
  server: SyncOverviewServer
  tokens: SyncPairToken[]
  peers: SyncPeer[]
  auto_pull_on_enter: boolean
  unresolved_conflict_count: number
}

export type ConflictResolution = 'keep_local' | 'keep_remote' | 'manual'

export interface SyncConflict {
  conflict_id: string
  entity_type: string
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
  status: 'unresolved' | 'resolved'
  resolution: ConflictResolution | null
  resolved_value: unknown
  resolved_at: string | null
  created_at: string
  updated_at: string
  peer_name: string
}

export interface SyncConflictList {
  conflicts: SyncConflict[]
  unresolved: number
}

export interface SyncLogPeer {
  peer_device_id: string
  peer_name: string
  sync_status: SyncRunStatus
  last_sync_at: string | null
  last_sent_seq: number
  last_received_seq: number
  pending_count: number
}

export interface SyncLogEntry {
  seq: number
  change_id: string
  device_id: string
  entity_type: string
  entity_id: string
  field: string
  action: 'create' | 'update' | 'delete'
  old_value: unknown
  new_value: unknown
  source: 'desktop' | 'mobile' | 'import' | 'pack' | 'remote'
  changed_at: string
  is_local: boolean
}

export interface SyncLogView {
  local_device_id: string
  peers: SyncLogPeer[]
  entries: SyncLogEntry[]
  unresolved_conflict_count: number
}

export interface BackupTableStat {
  name: string
  rows: number
}

export interface BackupSummary {
  file_path: string
  file_size: number
  user_version: number
  tables: BackupTableStat[]
}

export interface RestoreResult {
  restored: BackupSummary
  safe_copy_path: string
}

export interface SyncAssetTransferResult {
  downloaded: number
  skipped_existing: number
  skipped_url_only: number
  skipped_mode: number
  skipped_deleted: number
  failed: Array<{ asset_id: string; code: string; message: string }>
}

export interface SyncRunResult {
  pulled: number
  pushed: number
  applied: number
  conflicts: number
  blocked: boolean
  status: SyncRunStatus
  assets?: SyncAssetTransferResult
}

export interface SyncPeerRunOutput {
  peer_device_id: string
  peer_name: string
  ok: boolean
  result?: SyncRunResult
  error?: { code: string; message: string }
}

export interface SyncRunResponse {
  results: SyncPeerRunOutput[]
  overview: SyncOverview
}

export interface SyncResolveResponse {
  resolved: SyncConflict
  applied_fields: string[]
  unresolved: number
  unlocked: boolean
  conflicts: SyncConflict[]
  overview: SyncOverview
}

export interface AppInfo {
  app_version: string
  node_version: string
  electron_version: string
  chrome_version: string
  sqlite_ok: boolean
  db_path: string
  table_count: number
  schema_version: number
  journal_mode: string
  foreign_keys: number
}

export interface ProfileRecord {
  profile_id: string
  name: string
  address_line: string
  postal_city: string
  country: string
  email: string
  phone: string
  created_at: string
  updated_at: string
}

export interface ProductListFilter {
  query?: string
  status?: ProductStatus | null
  categoryId?: string | null
  includeDeleted?: boolean
  page?: number
  pageSize?: number
}

export interface ProductListItem {
  product_id: string
  sygnatura: string
  name: string
  brand: string
  category_path: string | null
  product_status: ProductStatus
  price: number | null
  stock: number
  description_excerpt: string
  updated_at: string
  deleted_at: string | null
}

export interface ProductDetail {
  product: Product
  assets: Asset[]
  changeLogs: ChangeLog[]
}

export type ProductUpdatePatch = Partial<
  Pick<
    Product,
    | 'sygnatura'
    | 'name'
    | 'category_id'
    | 'category_path'
    | 'offer_product_mode'
    | 'brand'
    | 'condition'
    | 'manufacturer_code'
    | 'package_condition'
    | 'gtin'
    | 'price'
    | 'stock'
    | 'description'
    | 'description_language'
    | 'safety_info'
    | 'listing_settings'
    | 'manufacturer_profile_id'
    | 'responsible_person_profile_id'
  >
>

export type ProfileType = 'manufacturer' | 'responsible'

export interface ProfileInput {
  name: string
  address_line: string
  postal_city: string
  country: string
  email: string
  phone: string
}

export interface SafetyInfoTemplate {
  template_id: string
  name: string
  category_scope: string | null
  content_pl: string
  requires_manual_confirm: boolean
  created_at: string
  updated_at: string
}

export interface SafetyInfoInput {
  name: string
  category_scope: string | null
  content_pl: string
  requires_manual_confirm: boolean
}

export interface TemplateInput {
  name: string
  template_type: TemplateType
  priority: number
  match_rules: TemplateMatchRules
  defaults: Record<string, unknown>
  category_defaults: Record<string, CategoryParams>
  field_policies: Record<string, TemplateFieldPolicy>
  manufacturer_profile_id: string | null
  responsible_person_profile_id: string | null
  safety_info_template_id: string | null
}

export type TemplatePatch = Partial<TemplateInput>

export interface TemplateApplyChange {
  field: string
  policy: string | null
  currentValue: unknown
  templateValue: unknown
  action: 'apply' | 'keep' | 'skip'
  reason?: string
}

export interface TemplateApplyPreviewItem {
  productId: string
  sygnatura: string
  name: string
  changes: TemplateApplyChange[]
  applyCount: number
}

export interface TemplateApplySummary {
  appliedProducts: number
  appliedFields: number
  skippedProducts: number
}

export interface CategorySuggestion {
  category_id: string
  category_path: string | null
  product_count: number
}

export interface ValidationIssueView {
  code: string
  field?: string
  message: string
  severity: 'error' | 'warning'
}

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; issues?: ValidationIssueView[] }

declare global {
  interface Window {
    allegroAPI: {
      getAppInfo: () => Promise<AppInfo>
      listProducts: (filter?: ProductListFilter) => Promise<IpcResult<{ items: ProductListItem[]; total: number }>>
      getProduct: (productId: string) => Promise<IpcResult<ProductDetail | null>>
      createProduct: (
        input: ProductCreateInput,
        templateId?: string | null,
      ) => Promise<IpcResult<{ productId: string; sygnatura: string }>>
      updateProduct: (productId: string, patch: ProductUpdatePatch) => Promise<IpcResult<{ updatedAt: string }>>
      setStatus: (productId: string, to: ProductStatus) => Promise<IpcResult<null>>
      deleteProduct: (productId: string) => Promise<IpcResult<null>>
      restoreProduct: (productId: string) => Promise<IpcResult<null>>
      confirmSafetyInfo: (productId: string) => Promise<IpcResult<null>>
      addAsset: (input: {
        productId: string
        sourcePath?: string | null
        url?: string | null
        isAiGenerated: boolean
        needsAiWatermark: boolean
      }) => Promise<IpcResult<Asset>>
      removeAsset: (assetId: string) => Promise<IpcResult<null>>
      reorderAssets: (productId: string, orderedAssetIds: string[]) => Promise<IpcResult<null>>
      setThumbnail: (assetId: string) => Promise<IpcResult<null>>
      updateAssetFlags: (
        assetId: string,
        isAiGenerated: boolean,
        needsAiWatermark: boolean,
      ) => Promise<IpcResult<null>>
      getPathForFile: (file: File) => string
      listProfiles: (type: ProfileType) => Promise<IpcResult<ProfileRecord[]>>
      createProfile: (type: ProfileType, input: ProfileInput) => Promise<IpcResult<ProfileRecord>>
      updateProfile: (type: ProfileType, profileId: string, patch: Partial<ProfileInput>) => Promise<IpcResult<ProfileRecord>>
      deleteProfile: (type: ProfileType, profileId: string) => Promise<IpcResult<null>>
      listSafetyInfoTemplates: () => Promise<IpcResult<SafetyInfoTemplate[]>>
      getSafetyInfoTemplate: (templateId: string) => Promise<IpcResult<SafetyInfoTemplate | null>>
      createSafetyInfoTemplate: (input: SafetyInfoInput) => Promise<IpcResult<SafetyInfoTemplate>>
      updateSafetyInfoTemplate: (
        templateId: string,
        patch: Partial<SafetyInfoInput>,
      ) => Promise<IpcResult<SafetyInfoTemplate>>
      deleteSafetyInfoTemplate: (templateId: string) => Promise<IpcResult<null>>
      listTemplates: () => Promise<IpcResult<ProductTemplate[]>>
      getTemplate: (templateId: string) => Promise<IpcResult<ProductTemplate | null>>
      createTemplate: (input: TemplateInput) => Promise<IpcResult<ProductTemplate>>
      updateTemplate: (templateId: string, patch: TemplatePatch) => Promise<IpcResult<ProductTemplate>>
      deleteTemplate: (templateId: string) => Promise<IpcResult<null>>
      previewTemplateApply: (payload: {
        templateId: string
        productIds: string[]
        overwriteExisting: boolean
      }) => Promise<IpcResult<TemplateApplyPreviewItem[]>>
      applyTemplate: (payload: {
        templateId: string
        productIds: string[]
        overwriteExisting: boolean
      }) => Promise<IpcResult<TemplateApplySummary>>
      listCategories: () => Promise<IpcResult<CategorySuggestion[]>>
      openCsvDialog: () => Promise<IpcResult<string | null>>
      saveCsvDialog: (defaultPath?: string) => Promise<IpcResult<string | null>>
      inspectCsv: (payload: {
        filePath: string
        delimiter?: CsvDelimiter
      }) => Promise<IpcResult<CsvInspectResult>>
      previewImport: (payload: ImportSourceInput & { limit?: number }) => Promise<IpcResult<ImportPreviewResult>>
      commitImport: (payload: ImportSourceInput) => Promise<IpcResult<ImportCommitResult>>
      saveImportErrorReport: (payload: {
        filePath: string
        issues: ImportRowIssue[]
      }) => Promise<IpcResult<null>>
      listMappings: () => Promise<IpcResult<ImportMappingRecord[]>>
      saveMapping: (input: {
        mappingId?: string | null
        name: string
        encoding: CsvEncoding
        delimiter: CsvDelimiter
        headerSignature: string[]
        fieldMap: Record<string, string>
      }) => Promise<IpcResult<ImportMappingRecord>>
      deleteMapping: (mappingId: string) => Promise<IpcResult<null>>
      saveExportDialog: () => Promise<IpcResult<string | null>>
      previewExport: (productIds: string[]) => Promise<IpcResult<ExportPreviewResult>>
      runExport: (productIds: string[], filePath: string) => Promise<IpcResult<ExportJobRecord>>
      listExportJobs: (limit?: number) => Promise<IpcResult<ExportJobRecord[]>>
      cancelExportJob: (jobId: string) => Promise<IpcResult<ExportJobRecord>>
      saveExportErrorReport: (payload: {
        filePath: string
        blocked: Array<{ product_id: string; sygnatura?: string; issues: Array<{ code: string; message: string; field?: string | null }> }>
      }) => Promise<IpcResult<null>>
      savePackDialog: () => Promise<IpcResult<string | null>>
      exportPack: (
        productIds: string[],
        filePath: string,
        includesAssets: boolean,
      ) => Promise<IpcResult<PackExportResult>>
      openPackDialog: () => Promise<IpcResult<string | null>>
      previewPackImport: (filePath: string) => Promise<IpcResult<PackImportPreview>>
      importPack: (filePath: string) => Promise<IpcResult<PackImportApplyResult>>
      getSyncOverview: () => Promise<IpcResult<SyncOverview>>
      renameSyncDevice: (deviceName: string) => Promise<IpcResult<SyncOverview>>
      generatePairToken: () => Promise<IpcResult<SyncOverview>>
      revokePairToken: (token: string) => Promise<IpcResult<SyncOverview>>
      revokeAllPairTokens: () => Promise<IpcResult<SyncOverview>>
      removeSyncPeer: (peerDeviceId: string) => Promise<IpcResult<SyncOverview>>
      setSyncAutoPull: (enabled: boolean) => Promise<IpcResult<SyncOverview>>
      getSyncConflicts: () => Promise<IpcResult<SyncConflictList>>
      getSyncLog: (limit?: number, source?: string) => Promise<IpcResult<SyncLogView>>
      resolveSyncConflict: (
        conflictId: string,
        resolution: ConflictResolution,
        manualValue: unknown,
      ) => Promise<IpcResult<SyncResolveResponse>>
      runSync: (peerDeviceId?: string) => Promise<IpcResult<SyncRunResponse>>
      fetchSyncAsset: (assetId: string) => Promise<IpcResult<{ asset_id: string; stored: boolean; skipped: boolean }>>
      getSyncAssetMode: () => Promise<IpcResult<{ mode: string }>>
      setSyncAssetMode: (mode: 'metadata' | 'on_demand' | 'full') => Promise<IpcResult<SyncOverview>>
      saveDbDialog: (defaultPath?: string) => Promise<IpcResult<string | null>>
      openDbDialog: () => Promise<IpcResult<string | null>>
      createBackup: (filePath: string) => Promise<IpcResult<BackupSummary>>
      verifyBackup: (filePath: string) => Promise<IpcResult<BackupSummary>>
      restoreBackup: (filePath: string) => Promise<IpcResult<RestoreResult>>
    }
  }
}

export {}
