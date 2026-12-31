import { defineStore } from 'pinia'

import type { PackImportApplyResult, PackImportPreview } from '../api'
import { unwrap } from '../util/ipc-result'

export const usePackImportStore = defineStore('packImport', {
  state: () => ({
    filePath: '',
    preview: null as PackImportPreview | null,
    result: null as PackImportApplyResult | null,
    loading: false,
    importing: false,
    error: '',
  }),
  getters: {
    /** `payload_ok` 已含「结构、版本、校验和、payload 契约」四道门，全过才允许应用。 */
    canImport: (state) => Boolean(state.preview?.payload_ok),
    hasConflicts: (state) => (state.preview?.counts.conflict ?? 0) > 0,
  },
  actions: {
    /** 选择离线包后立即出预览；取消选择时保留当前状态。 */
    async pickAndPreview(): Promise<PackImportPreview | null> {
      this.error = ''
      this.loading = true
      try {
        const filePath = unwrap(await window.allegroAPI.openPackDialog())
        if (!filePath) return null
        this.filePath = filePath
        this.result = null
        this.preview = unwrap(await window.allegroAPI.previewPackImport(filePath))
        return this.preview
      } catch (error) {
        this.preview = null
        this.error = error instanceof Error ? error.message : String(error)
        return null
      } finally {
        this.loading = false
      }
    },
    /** 应用导入后重新预览同一文件：此时应基本判为「与本地一致」，用以确认落库结果。 */
    async apply(): Promise<PackImportApplyResult | null> {
      if (!this.canImport || this.filePath.length === 0) return null
      this.importing = true
      this.error = ''
      try {
        this.result = unwrap(await window.allegroAPI.importPack(this.filePath))
        this.preview = unwrap(await window.allegroAPI.previewPackImport(this.filePath))
        return this.result
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
        return null
      } finally {
        this.importing = false
      }
    },
    reset(): void {
      this.$reset()
    },
  },
})
