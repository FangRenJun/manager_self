import { defineStore } from 'pinia'

import type { BackupSummary, RestoreResult } from '../api'
import { unwrap } from '../util/ipc-result'

/** 备份恢复只做 UI 状态编排；文件对话框、校验与落盘全部在主进程完成。 */
export const useBackupStore = defineStore('backup', {
  state: () => ({
    lastBackup: null as BackupSummary | null,
    restorePreview: null as BackupSummary | null,
    restoreResult: null as RestoreResult | null,
    busy: false,
    error: '',
  }),
  actions: {
    /** 保存位置对话框 → 主进程整库复制并校验，返回备份文件路径（取消返回 null）。 */
    async backup(): Promise<string | null> {
      this.busy = true
      this.error = ''
      try {
        const filePath = unwrap(await window.allegroAPI.saveDbDialog())
        if (!filePath) return null
        this.lastBackup = unwrap(await window.allegroAPI.createBackup(filePath))
        return filePath
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
        return null
      } finally {
        this.busy = false
      }
    },
    /** 选择备份文件并只读校验，通过后展示摘要供确认恢复。 */
    async pickRestoreFile(): Promise<void> {
      this.busy = true
      this.error = ''
      this.restorePreview = null
      this.restoreResult = null
      try {
        const filePath = unwrap(await window.allegroAPI.openDbDialog())
        if (!filePath) return
        this.restorePreview = unwrap(await window.allegroAPI.verifyBackup(filePath))
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      } finally {
        this.busy = false
      }
    },
    /** 确认恢复：主进程先存安全副本再覆盖当前库，成功后返回安全副本路径。 */
    async confirmRestore(): Promise<string | null> {
      if (!this.restorePreview) return null
      this.busy = true
      this.error = ''
      try {
        this.restoreResult = unwrap(await window.allegroAPI.restoreBackup(this.restorePreview.file_path))
        return this.restoreResult.safe_copy_path
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
        return null
      } finally {
        this.busy = false
      }
    },
  },
})
