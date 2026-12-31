import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { ProductTemplate } from '@allegro/core/web'

import { getAppDb } from '../db/appDb'
import { getIdentity } from '../sync/identity'
import { listProducts, type ProductListItem } from '../repositories/products'
import { listTemplates } from '../repositories/templates'
import type { ExportPreviewResult, ExportRunResult } from '../repositories/csvExport'
import { previewExport, runExport } from '../repositories/csvExport'
import type { CsvInspectResult, ImportCommitResult, ImportPreviewResult } from '../repositories/csvImport'
import {
  buildImportErrorReportCsv,
  commitImport,
  importErrorFileName,
  inspectCsv,
  previewImport,
} from '../repositories/csvImport'
import type { ImportMappingRecord } from '../repositories/csvMapping'
import { deleteMapping, listMappings, saveMapping } from '../repositories/csvMapping'
import type { CsvFilePort } from '../repositories/csvFilePort'
import { pluginCsvFilePort } from '../repositories/csvFilePort'
import { guessFieldMap, mappingMatchesSignature } from '../util/csv-mapping'

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}

export const useCsvStore = defineStore('csv', () => {
  // —— 导出侧 ——
  const candidates = ref<ProductListItem[]>([])
  const exportIds = ref<string[]>([])
  const exportPreview = ref<ExportPreviewResult | null>(null)
  const exportResult = ref<ExportRunResult | null>(null)

  // —— 导入侧 ——
  const csvFiles = ref<string[]>([])
  const selectedFile = ref('')
  const inspect = ref<CsvInspectResult | null>(null)
  const fieldMap = ref<Record<string, string>>({})
  const mappings = ref<ImportMappingRecord[]>([])
  const mappingNote = ref('')
  const templates = ref<ProductTemplate[]>([])
  const applyTemplateId = ref('')
  const importPreview = ref<ImportPreviewResult | null>(null)
  const commitResult = ref<ImportCommitResult | null>(null)
  const errorReport = ref<{ fileName: string; uri: string } | null>(null)

  const loading = ref(false)
  const exporting = ref(false)
  const importing = ref(false)
  const error = ref('')
  const notice = ref('')

  const canExport = computed(() => exportIds.value.length > 0 && exportPreview.value?.can_export === true)
  const exportBlockedCount = computed(() => exportPreview.value?.blocked.length ?? 0)
  const canImport = computed(() => Boolean(selectedFile.value) && inspect.value !== null)

  async function deviceId(): Promise<string> {
    const db = await getAppDb()
    return (await getIdentity(db)).device_id
  }

  /** 列 ready 商品、缓存目录 CSV、历史映射与模板列表。 */
  async function load(port: CsvFilePort = pluginCsvFilePort): Promise<void> {
    error.value = ''
    loading.value = true
    try {
      const db = await getAppDb()
      const [rows, files, saved, tpl] = await Promise.all([
        listProducts(db, { statuses: ['ready'] }),
        port.listCsvFiles(),
        listMappings(db),
        listTemplates(db),
      ])
      candidates.value = rows
      csvFiles.value = files
      mappings.value = saved
      templates.value = tpl
      exportIds.value = exportIds.value.filter((id) => rows.some((row) => row.product_id === id))
      if (exportIds.value.length > 0) {
        exportPreview.value = await previewExport(db, exportIds.value)
      } else {
        exportPreview.value = null
      }
    } catch (cause) {
      error.value = messageOf(cause, '加载 CSV 工作台失败')
    } finally {
      loading.value = false
    }
  }

  /** 勾选/取消导出商品并刷新预览。 */
  async function toggleExport(productId: string, checked: boolean): Promise<void> {
    error.value = ''
    notice.value = ''
    exportResult.value = null
    exportIds.value = checked
      ? [...new Set([...exportIds.value, productId])]
      : exportIds.value.filter((id) => id !== productId)
    if (exportIds.value.length === 0) {
      exportPreview.value = null
      return
    }
    try {
      exportPreview.value = await previewExport(await getAppDb(), exportIds.value)
    } catch (cause) {
      exportPreview.value = null
      error.value = messageOf(cause, '导出预览失败')
    }
  }

  /** 生成 CSV → 写缓存目录 → 交系统分享。 */
  async function exportAndShare(port: CsvFilePort = pluginCsvFilePort): Promise<boolean> {
    error.value = ''
    notice.value = ''
    exporting.value = true
    try {
      const result = await runExport(await getAppDb(), exportIds.value, port)
      await port.share(result.uri, result.fileName)
      exportResult.value = result
      notice.value = `已导出 ${result.exportedCount} 个商品：${result.fileName}`
      return true
    } catch (cause) {
      exportResult.value = null
      error.value = messageOf(cause, '导出 CSV 失败')
      return false
    } finally {
      exporting.value = false
    }
  }

  /** 选择 CSV 文件：解析表头、猜测映射、按签名命中历史映射则自动套用。 */
  async function selectCsv(fileName: string, port: CsvFilePort = pluginCsvFilePort): Promise<void> {
    error.value = ''
    notice.value = ''
    selectedFile.value = fileName
    importPreview.value = null
    commitResult.value = null
    errorReport.value = null
    loading.value = true
    try {
      const info = await inspectCsv(await getAppDb(), port, { fileName })
      inspect.value = info
      fieldMap.value = guessFieldMap(info.headers)
      mappingNote.value = ''
      const hit = mappings.value.find((mapping) => mappingMatchesSignature(mapping, info.header_signature))
      if (hit) {
        fieldMap.value = { ...hit.field_map }
        mappingNote.value = `已套用保存的映射「${hit.name}」`
      }
    } catch (cause) {
      inspect.value = null
      error.value = messageOf(cause, '解析 CSV 文件失败')
    } finally {
      loading.value = false
    }
  }

  function setTarget(header: string, target: string): void {
    fieldMap.value = { ...fieldMap.value, [header]: target }
    importPreview.value = null
  }

  /** 手动套用历史映射（按 ID）。 */
  function useMapping(mappingId: string): void {
    const hit = mappings.value.find((mapping) => mapping.mapping_id === mappingId)
    if (!hit) return
    fieldMap.value = { ...hit.field_map }
    mappingNote.value = `已套用保存的映射「${hit.name}」`
    importPreview.value = null
  }

  /** 保存当前列映射；映射目标非法时仓储会拒绝落库。 */
  async function saveCurrentMapping(name: string): Promise<boolean> {
    error.value = ''
    if (!inspect.value) {
      error.value = '请先选择并解析 CSV 文件'
      return false
    }
    try {
      const db = await getAppDb()
      const saved = await saveMapping(db, {
        name,
        encoding: inspect.value.encoding,
        delimiter: inspect.value.delimiter,
        headerSignature: inspect.value.header_signature,
        fieldMap: fieldMap.value,
      })
      mappings.value = await listMappings(db)
      mappingNote.value = `已保存映射「${saved.name}」`
      return true
    } catch (cause) {
      error.value = messageOf(cause, '保存映射失败')
      return false
    }
  }

  async function removeMapping(mappingId: string): Promise<void> {
    error.value = ''
    try {
      const db = await getAppDb()
      await deleteMapping(db, mappingId)
      mappings.value = await listMappings(db)
    } catch (cause) {
      error.value = messageOf(cause, '删除映射失败')
    }
  }

  function sourceInput(): {
    fileName: string
    delimiter?: ',' | ';'
    fieldMap: Record<string, string>
    applyTemplateId: string | null
  } {
    return {
      fileName: selectedFile.value,
      delimiter: inspect.value?.delimiter,
      fieldMap: { ...fieldMap.value },
      applyTemplateId: applyTemplateId.value || null,
    }
  }

  async function runPreviewImport(port: CsvFilePort = pluginCsvFilePort): Promise<void> {
    error.value = ''
    commitResult.value = null
    errorReport.value = null
    try {
      importPreview.value = await previewImport(await getAppDb(), port, sourceInput())
    } catch (cause) {
      importPreview.value = null
      error.value = messageOf(cause, '导入预览失败')
    }
  }

  /** 确认导入：逐行建商品；有错误行时同步生成错误清单文件。 */
  async function runImport(port: CsvFilePort = pluginCsvFilePort): Promise<boolean> {
    error.value = ''
    notice.value = ''
    importing.value = true
    try {
      const db = await getAppDb()
      commitResult.value = await commitImport(db, port, sourceInput(), await deviceId())
      notice.value = `导入完成：新建 ${commitResult.value.created}，跳过 ${commitResult.value.failed}`
      if (commitResult.value.errors.length > 0) {
        const csv = buildImportErrorReportCsv(commitResult.value.errors)
        const fileName = importErrorFileName()
        const uri = await port.writeCsv(fileName, new TextEncoder().encode(csv))
        errorReport.value = { fileName, uri }
      } else {
        errorReport.value = null
      }
      importPreview.value = null
      return true
    } catch (cause) {
      commitResult.value = null
      error.value = messageOf(cause, '导入失败')
      return false
    } finally {
      importing.value = false
    }
  }

  async function shareErrorReport(port: CsvFilePort = pluginCsvFilePort): Promise<void> {
    if (!errorReport.value) return
    error.value = ''
    try {
      await port.share(errorReport.value.uri, errorReport.value.fileName)
    } catch (cause) {
      error.value = messageOf(cause, '分享错误清单失败')
    }
  }

  return {
    candidates,
    exportIds,
    exportPreview,
    exportResult,
    csvFiles,
    selectedFile,
    inspect,
    fieldMap,
    mappings,
    mappingNote,
    templates,
    applyTemplateId,
    importPreview,
    commitResult,
    errorReport,
    loading,
    exporting,
    importing,
    error,
    notice,
    canExport,
    canImport,
    exportBlockedCount,
    load,
    toggleExport,
    exportAndShare,
    selectCsv,
    setTarget,
    useMapping,
    saveCurrentMapping,
    removeMapping,
    runPreviewImport,
    runImport,
    shareErrorReport,
  }
})
