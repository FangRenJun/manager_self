import { contextBridge, ipcRenderer, webUtils } from 'electron'

import type { ProductCreateInput, ProductStatus } from '@allegro/core'

import type { ProfileInput, ProfileType } from './services/profileWriteService'
import type { CsvSourceInput } from './services/csvImportService'
import type { ImportRowIssue } from '@allegro/core/csv'
import type { ExportReportBlockedItem } from '@allegro/core/csv'
import type { MappingInput } from './services/mappingService'
import type { ProductUpdatePatch } from './services/productWriteService'
import type { SafetyInfoInput } from './services/safetyInfoService'
import type { TemplateInput, TemplatePatch } from './services/templateWriteService'
import type { ProductListFilter } from './services/types'

contextBridge.exposeInMainWorld('allegroAPI', {
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  listProducts: (filter?: ProductListFilter) => ipcRenderer.invoke('products:list', filter),
  getProduct: (productId: string) => ipcRenderer.invoke('products:get', { productId }),
  createProduct: (input: ProductCreateInput, templateId?: string | null) =>
    ipcRenderer.invoke('products:create', { input, templateId: templateId ?? null }),
  listCategories: () => ipcRenderer.invoke('products:categories'),
  updateProduct: (productId: string, patch: ProductUpdatePatch) =>
    ipcRenderer.invoke('products:update', { productId, patch }),
  setStatus: (productId: string, to: ProductStatus) => ipcRenderer.invoke('products:setStatus', { productId, to }),
  deleteProduct: (productId: string) => ipcRenderer.invoke('products:delete', { productId }),
  restoreProduct: (productId: string) => ipcRenderer.invoke('products:restore', { productId }),
  confirmSafetyInfo: (productId: string) => ipcRenderer.invoke('products:confirmSafetyInfo', { productId }),
  addAsset: (input: {
    productId: string
    sourcePath?: string | null
    url?: string | null
    isAiGenerated: boolean
    needsAiWatermark: boolean
  }) => ipcRenderer.invoke('assets:add', input),
  removeAsset: (assetId: string) => ipcRenderer.invoke('assets:remove', { assetId }),
  reorderAssets: (productId: string, orderedAssetIds: string[]) =>
    ipcRenderer.invoke('assets:reorder', { productId, orderedAssetIds }),
  setThumbnail: (assetId: string) => ipcRenderer.invoke('assets:setThumbnail', { assetId }),
  updateAssetFlags: (assetId: string, isAiGenerated: boolean, needsAiWatermark: boolean) =>
    ipcRenderer.invoke('assets:updateFlags', { assetId, isAiGenerated, needsAiWatermark }),
  getPathForFile: (file: File) => webUtils.getPathForFile(file),
  listProfiles: (type: ProfileType) => ipcRenderer.invoke('profiles:list', { type }),
  createProfile: (type: ProfileType, input: ProfileInput) => ipcRenderer.invoke('profiles:create', { type, input }),
  updateProfile: (type: ProfileType, profileId: string, patch: Partial<ProfileInput>) =>
    ipcRenderer.invoke('profiles:update', { type, profileId, patch }),
  deleteProfile: (type: ProfileType, profileId: string) =>
    ipcRenderer.invoke('profiles:delete', { type, profileId }),
  listSafetyInfoTemplates: () => ipcRenderer.invoke('safetyInfo:list'),
  getSafetyInfoTemplate: (templateId: string) => ipcRenderer.invoke('safetyInfo:get', { templateId }),
  createSafetyInfoTemplate: (input: SafetyInfoInput) => ipcRenderer.invoke('safetyInfo:create', { input }),
  updateSafetyInfoTemplate: (templateId: string, patch: Partial<SafetyInfoInput>) =>
    ipcRenderer.invoke('safetyInfo:update', { templateId, patch }),
  deleteSafetyInfoTemplate: (templateId: string) =>
    ipcRenderer.invoke('safetyInfo:delete', { templateId }),
  listTemplates: () => ipcRenderer.invoke('templates:list'),
  getTemplate: (templateId: string) => ipcRenderer.invoke('templates:get', { templateId }),
  createTemplate: (input: TemplateInput) => ipcRenderer.invoke('templates:create', { input }),
  updateTemplate: (templateId: string, patch: TemplatePatch) =>
    ipcRenderer.invoke('templates:update', { templateId, patch }),
  deleteTemplate: (templateId: string) => ipcRenderer.invoke('templates:delete', { templateId }),
  previewTemplateApply: (payload: { templateId: string; productIds: string[]; overwriteExisting: boolean }) =>
    ipcRenderer.invoke('templates:preview', payload),
  applyTemplate: (payload: { templateId: string; productIds: string[]; overwriteExisting: boolean }) =>
    ipcRenderer.invoke('templates:apply', payload),
  openCsvDialog: () => ipcRenderer.invoke('dialog:openCsv'),
  saveCsvDialog: (defaultPath?: string) => ipcRenderer.invoke('dialog:saveCsv', { defaultPath }),
  inspectCsv: (payload: { filePath: string; delimiter?: string }) =>
    ipcRenderer.invoke('csv:inspect', payload),
  previewImport: (payload: CsvSourceInput & { limit?: number }) => ipcRenderer.invoke('csv:previewImport', payload),
  commitImport: (payload: CsvSourceInput) => ipcRenderer.invoke('csv:commitImport', payload),
  saveImportErrorReport: (payload: { filePath: string; issues: ImportRowIssue[] }) =>
    ipcRenderer.invoke('csv:saveErrorReport', payload),
  listMappings: () => ipcRenderer.invoke('mappings:list'),
  saveMapping: (input: MappingInput) => ipcRenderer.invoke('mappings:save', { input }),
  deleteMapping: (mappingId: string) => ipcRenderer.invoke('mappings:delete', { mappingId }),
  saveExportDialog: () => ipcRenderer.invoke('dialog:saveExport'),
  previewExport: (productIds: string[]) => ipcRenderer.invoke('export:preview', { productIds }),
  runExport: (productIds: string[], filePath: string) =>
    ipcRenderer.invoke('export:run', { productIds, filePath }),
  listExportJobs: (limit?: number) => ipcRenderer.invoke('export:jobs', { limit }),
  cancelExportJob: (jobId: string) => ipcRenderer.invoke('export:cancel', { jobId }),
  saveExportErrorReport: (payload: { filePath: string; blocked: ExportReportBlockedItem[] }) =>
    ipcRenderer.invoke('export:saveErrorReport', payload),
  savePackDialog: () => ipcRenderer.invoke('dialog:savePack'),
  exportPack: (productIds: string[], filePath: string, includesAssets: boolean) =>
    ipcRenderer.invoke('packs:export', { productIds, filePath, includesAssets }),
  openPackDialog: () => ipcRenderer.invoke('dialog:openPack'),
  previewPackImport: (filePath: string) => ipcRenderer.invoke('packs:previewImport', { filePath }),
  importPack: (filePath: string) => ipcRenderer.invoke('packs:import', { filePath }),
  getSyncOverview: () => ipcRenderer.invoke('sync:overview'),
  renameSyncDevice: (deviceName: string) => ipcRenderer.invoke('sync:renameDevice', { deviceName }),
  generatePairToken: () => ipcRenderer.invoke('sync:generatePairToken'),
  revokePairToken: (token: string) => ipcRenderer.invoke('sync:revokePairToken', { token }),
  revokeAllPairTokens: () => ipcRenderer.invoke('sync:revokeAllPairTokens'),
  removeSyncPeer: (peerDeviceId: string) => ipcRenderer.invoke('sync:removePeer', { peerDeviceId }),
  setSyncAutoPull: (enabled: boolean) => ipcRenderer.invoke('sync:setAutoPull', { enabled }),
  getSyncConflicts: () => ipcRenderer.invoke('sync:conflicts'),
  getSyncLog: (limit?: number, source?: string) => ipcRenderer.invoke('sync:log', { limit, source }),
  resolveSyncConflict: (conflictId: string, resolution: string, manualValue: unknown) =>
    ipcRenderer.invoke('sync:resolveConflict', { conflictId, resolution, manualValue }),
  runSync: (peerDeviceId?: string) => ipcRenderer.invoke('sync:runSync', { peerDeviceId }),
  fetchSyncAsset: (assetId: string) => ipcRenderer.invoke('sync:fetchAsset', { assetId }),
  getSyncAssetMode: () => ipcRenderer.invoke('sync:assetMode'),
  setSyncAssetMode: (mode: string) => ipcRenderer.invoke('sync:setAssetMode', { mode }),
  saveDbDialog: (defaultPath?: string) => ipcRenderer.invoke('dialog:saveDb', { defaultPath }),
  openDbDialog: () => ipcRenderer.invoke('dialog:openDb'),
  createBackup: (filePath: string) => ipcRenderer.invoke('backup:create', { filePath }),
  verifyBackup: (filePath: string) => ipcRenderer.invoke('backup:verify', { filePath }),
  restoreBackup: (filePath: string) => ipcRenderer.invoke('backup:restore', { filePath }),
})
