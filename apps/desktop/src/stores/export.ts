import { defineStore } from 'pinia'

import { exportErrorFileName } from '@allegro/core/csv'

import type { ExportJobRecord, ExportPreviewResult, PackExportResult } from '../api'
import { unwrap } from '../util/ipc-result'

export const useExportStore = defineStore('export', {
  state: () => ({
    /** 纯 UI 状态：选中商品与预览结果不落库，刷新后由路由重新带入。 */
    productIds: [] as string[],
    preview: null as ExportPreviewResult | null,
    jobs: [] as ExportJobRecord[],
    loadingPreview: false,
    loadingJobs: false,
    running: false,
    /** 离线包是否携带图片二进制（关闭时只带资产元数据）。 */
    includesAssets: true,
    exportingPack: false,
    lastPack: null as PackExportResult | null,
    error: '',
    lastFile: '',
  }),
  getters: {
    canExport: (state) => Boolean(state.preview?.can_export),
    blockedCount: (state) => state.preview?.blocked.length ?? 0,
    warningCount: (state) => state.preview?.warnings_count ?? 0,
  },
  actions: {
    setProductIds(ids: string[]): void {
      this.productIds = ids.map((id) => String(id)).filter((id) => id.length > 0)
      this.preview = null
      this.error = ''
      this.lastFile = ''
      this.lastPack = null
    },
    async loadPreview(): Promise<void> {
      if (this.productIds.length === 0) {
        this.preview = null
        this.error = '未选择商品，请回商品库勾选后再导出'
        return
      }
      this.loadingPreview = true
      this.error = ''
      try {
        this.preview = unwrap(await window.allegroAPI.previewExport([...this.productIds]))
      } catch (error) {
        this.preview = null
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.loadingPreview = false
      }
    },
    /** 选择保存位置后一次性完成 queued → running → succeeded/failed。 */
    async exportNow(): Promise<string | null> {
      if (!this.canExport) return null
      this.running = true
      this.error = ''
      try {
        const filePath = unwrap(await window.allegroAPI.saveExportDialog())
        if (!filePath) return null
        const job = unwrap(await window.allegroAPI.runExport([...this.productIds], filePath))
        this.lastFile = job.file_path
        return job.file_path
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
        return null
      } finally {
        this.running = false
      }
    },
    /** 离线包导出（Phase 4 仅 `full`）；成功后展示记录数/资产数/大小/sha256。 */
    async exportPackNow(): Promise<PackExportResult | null> {
      if (!this.canExport) return null
      this.exportingPack = true
      this.error = ''
      try {
        const filePath = unwrap(await window.allegroAPI.savePackDialog())
        if (!filePath) return null
        const result = unwrap(
          await window.allegroAPI.exportPack([...this.productIds], filePath, this.includesAssets),
        )
        this.lastPack = result
        return result
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
        return null
      } finally {
        this.exportingPack = false
      }
    },
    /** 把预览的阻断明细存成错误报告 CSV（复用导入侧 saveCsv 对话框）。 */
    async saveErrorReport(): Promise<string | null> {
      const blocked = (this.preview?.blocked ?? []).map((item) => ({
        product_id: item.product_id,
        sygnatura: item.sygnatura,
        issues: item.issues.filter((issue) => issue.severity === 'error').map((issue) => ({
          code: String(issue.code),
          message: String(issue.message),
          field: issue.field ?? null,
        })),
      }))
      if (blocked.length === 0) return null
      this.error = ''
      try {
        const filePath = unwrap(await window.allegroAPI.saveCsvDialog(exportErrorFileName()))
        if (!filePath) return null
        unwrap(await window.allegroAPI.saveExportErrorReport({ filePath, blocked }))
        return filePath
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
        return null
      }
    },
    async loadJobs(): Promise<void> {
      this.loadingJobs = true
      this.error = ''
      try {
        this.jobs = unwrap(await window.allegroAPI.listExportJobs())
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.loadingJobs = false
      }
    },
    async cancel(jobId: string): Promise<void> {
      try {
        unwrap(await window.allegroAPI.cancelExportJob(jobId))
        await this.loadJobs()
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
    },
    reset(): void {
      this.$reset()
    },
  },
})
