import type { PackImportApplyResult, PackImportPreview } from '@allegro/core/web'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { getAppDb } from '../db/appDb'
import { getIdentity } from '../sync/identity'
import { previewMobilePackExport, exportMobilePack } from '../sync/packExport'
import type { MobilePackExportPreview, MobilePackExportResult } from '../sync/packExport'
import { pluginPackFilePort } from '../sync/packFilePort'
import type { PackFilePort } from '../sync/packFilePort'
import { applyMobilePackImport, previewMobilePackImport } from '../sync/packImport'

const APP_VERSION = '0.1.0'

export const usePackStore = defineStore('pack', () => {
  const files = ref<string[]>([])
  const selected = ref('')
  const preview = ref<PackImportPreview | null>(null)
  const result = ref<PackImportApplyResult | null>(null)
  const exportPreview = ref<MobilePackExportPreview | null>(null)
  const exportResult = ref<MobilePackExportResult | null>(null)
  const loading = ref(false)
  const importing = ref(false)
  const exporting = ref(false)
  const error = ref('')
  const notice = ref('')

  const canImport = computed(() => Boolean(selected.value) && preview.value?.payload_ok === true)
  const hasConflicts = computed(() => (preview.value?.counts.conflict ?? 0) > 0)
  const canExport = computed(() => exportPreview.value?.ok === true)
  const blockedCount = computed(() => exportPreview.value?.blocked.length ?? 0)

  async function deviceId(): Promise<string> {
    const db = await getAppDb()
    return (await getIdentity(db)).device_id
  }

  /** 列缓存目录里的包，并顺带刷新导出前校验。 */
  async function load(port: PackFilePort = pluginPackFilePort): Promise<void> {
    error.value = ''
    loading.value = true
    try {
      const db = await getAppDb()
      files.value = await port.listPackFiles()
      if (selected.value && !files.value.includes(selected.value)) reset()
      exportPreview.value = await previewMobilePackExport(db)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载离线包状态失败'
    } finally {
      loading.value = false
    }
  }

  async function selectFile(fileName: string, port: PackFilePort = pluginPackFilePort): Promise<void> {
    error.value = ''
    notice.value = ''
    result.value = null
    selected.value = fileName
    loading.value = true
    try {
      const db = await getAppDb()
      preview.value = await previewMobilePackImport(db, port, fileName, { deviceId: await deviceId() })
    } catch (cause) {
      preview.value = null
      error.value = cause instanceof Error ? cause.message : '预览离线包失败'
    } finally {
      loading.value = false
    }
  }

  async function applyImport(port: PackFilePort = pluginPackFilePort): Promise<boolean> {
    error.value = ''
    notice.value = ''
    importing.value = true
    try {
      const db = await getAppDb()
      const device = await deviceId()
      result.value = await applyMobilePackImport(db, port, selected.value, { deviceId: device })
      notice.value = `导入完成：新建 ${result.value.counts.create}，更新 ${result.value.counts.update}`
      // 导入后重新预览同一文件，用以确认落库结果（应全部变为跳过）
      preview.value = await previewMobilePackImport(db, port, selected.value, { deviceId: device })
      exportPreview.value = await previewMobilePackExport(db)
      return true
    } catch (cause) {
      result.value = null
      error.value = cause instanceof Error ? cause.message : '导入失败'
      return false
    } finally {
      importing.value = false
    }
  }

  async function refreshExportPreview(): Promise<void> {
    error.value = ''
    loading.value = true
    try {
      exportPreview.value = await previewMobilePackExport(await getAppDb())
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '导出校验失败'
    } finally {
      loading.value = false
    }
  }

  /** 生成离线包 → 写缓存目录 → 交系统分享。有阻断项时不产文件。 */
  async function exportAndShare(port: PackFilePort = pluginPackFilePort): Promise<boolean> {
    error.value = ''
    notice.value = ''
    exporting.value = true
    try {
      const db = await getAppDb()
      exportResult.value = await exportMobilePack(
        db,
        { deviceId: await deviceId(), appVersion: APP_VERSION },
        port,
      )
      notice.value = `已生成 ${exportResult.value.file_name}（${exportResult.value.product_count} 个商品）并交系统分享`
      return true
    } catch (cause) {
      exportResult.value = null
      error.value = cause instanceof Error ? cause.message : '导出离线包失败'
      return false
    } finally {
      exporting.value = false
    }
  }

  function reset(): void {
    selected.value = ''
    preview.value = null
    result.value = null
  }

  return {
    files,
    selected,
    preview,
    result,
    exportPreview,
    exportResult,
    loading,
    importing,
    exporting,
    error,
    notice,
    canImport,
    hasConflicts,
    canExport,
    blockedCount,
    load,
    selectFile,
    applyImport,
    refreshExportPreview,
    exportAndShare,
    reset,
  }
})
