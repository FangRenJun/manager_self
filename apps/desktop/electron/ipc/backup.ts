import { dialog, ipcMain } from 'electron'

import type { DatabaseHandle } from '../db/connection'
import { backupFileName, createBackup, restoreBackup, verifyBackupFile } from '../services/backupService'
import { wrap } from './result'

export interface BackupIpcHooks {
  getDb: () => DatabaseHandle
  /** 恢复成功后主进程用新句柄替换当前连接（并重启同步服务）。 */
  onRestored: (handle: DatabaseHandle) => void
}

export function registerBackupIpc(hooks: BackupIpcHooks): void {
  ipcMain.handle('dialog:saveDb', async (_event, payload?: { defaultPath?: string }) => {
    const result = await dialog.showSaveDialog({
      title: '保存数据库备份',
      defaultPath: payload?.defaultPath ?? backupFileName(),
      filters: [{ name: 'SQLite 数据库', extensions: ['sqlite'] }],
    })
    return { ok: true as const, data: result.canceled ? null : (result.filePath ?? null) }
  })

  ipcMain.handle('dialog:openDb', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择备份文件',
      filters: [{ name: 'SQLite 数据库', extensions: ['sqlite'] }],
      properties: ['openFile'],
    })
    return { ok: true as const, data: result.canceled ? null : (result.filePaths[0] ?? null) }
  })

  ipcMain.handle('backup:create', (_event, payload: { filePath: string }) =>
    wrap(() => createBackup(hooks.getDb(), String(payload?.filePath ?? ''))),
  )

  ipcMain.handle('backup:verify', (_event, payload: { filePath: string }) =>
    wrap(() => verifyBackupFile(String(payload?.filePath ?? ''))),
  )

  ipcMain.handle('backup:restore', (_event, payload: { filePath: string }) =>
    wrap(() => {
      const result = restoreBackup(hooks.getDb(), String(payload?.filePath ?? ''))
      hooks.onRestored(result.handle)
      return { restored: result.restored, safe_copy_path: result.safe_copy_path }
    }),
  )
}
