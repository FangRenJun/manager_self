import { dirname } from 'node:path'
import { writeFileSync } from 'node:fs'

import { app, dialog, ipcMain } from 'electron'

import { buildExportErrorReportCsv } from '@allegro/core/csv'
import type { ExportReportBlockedItem } from '@allegro/core/csv'

import type { DatabaseHandle } from '../db/connection'
import { exportFileName, previewExport } from '../services/csvExportService'
import { cancelExportJob, listExportJobs, runExport } from '../services/exportJobService'
import { exportPack, packFileName } from '../services/packExportService'
import { applyPackImport, previewPackImport } from '../services/packImportService'
import { DESKTOP_DEVICE_ID } from './device'
import { wrap, wrapAsync } from './result'

type PreviewPayload = { productIds?: string[] }
type RunPayload = { productIds?: string[]; filePath?: string }
type PackPayload = { productIds?: string[]; filePath?: string; includesAssets?: boolean }

function productIdsOf(payload: PreviewPayload | undefined): string[] {
  return Array.isArray(payload?.productIds) ? payload.productIds.map((id) => String(id)) : []
}

export function registerExportIpc(getDb: () => DatabaseHandle): void {
  ipcMain.handle('export:preview', (_event, payload: PreviewPayload) =>
    wrap(() => previewExport(getDb().db, productIdsOf(payload))),
  )

  ipcMain.handle('export:run', (_event, payload: RunPayload) =>
    wrap(() =>
      runExport(
        getDb().db,
        { productIds: productIdsOf(payload), filePath: String(payload?.filePath ?? '') },
        DESKTOP_DEVICE_ID,
      ),
    ),
  )

  ipcMain.handle('export:jobs', (_event, payload?: { limit?: number }) =>
    wrap(() => listExportJobs(getDb().db, payload?.limit)),
  )

  ipcMain.handle('export:cancel', (_event, payload: { jobId?: string }) =>
    wrap(() => cancelExportJob(getDb().db, String(payload?.jobId ?? ''))),
  )

  ipcMain.handle(
    'export:saveErrorReport',
    (_event, payload: { filePath?: string; blocked?: ExportReportBlockedItem[] }) =>
      wrap(() => {
        const csv = buildExportErrorReportCsv(payload.blocked ?? [])
        writeFileSync(String(payload.filePath), csv, 'utf8')
        return null
      }),
  )

  ipcMain.handle('packs:export', (_event, payload: PackPayload) =>
    wrapAsync(() =>
      exportPack(
        getDb().db,
        {
          productIds: productIdsOf(payload),
          filePath: String(payload?.filePath ?? ''),
          includesAssets: Boolean(payload?.includesAssets),
        },
        {
          userDataDir: dirname(getDb().path),
          appVersion: app.getVersion(),
          deviceId: DESKTOP_DEVICE_ID,
        },
      ),
    ),
  )

  ipcMain.handle('dialog:openPack', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择离线包',
      properties: ['openFile'],
      filters: [{ name: 'Allegro Pack', extensions: ['allegro-pack'] }],
    })
    return { ok: true as const, data: result.canceled ? null : (result.filePaths[0] ?? null) }
  })

  ipcMain.handle('packs:previewImport', (_event, payload: { filePath?: string }) =>
    wrapAsync(() =>
      previewPackImport(getDb().db, String(payload?.filePath ?? ''), {
        userDataDir: dirname(getDb().path),
        deviceId: DESKTOP_DEVICE_ID,
      }),
    ),
  )

  ipcMain.handle('packs:import', (_event, payload: { filePath?: string }) =>
    wrapAsync(() =>
      applyPackImport(getDb().db, String(payload?.filePath ?? ''), {
        userDataDir: dirname(getDb().path),
        deviceId: DESKTOP_DEVICE_ID,
      }),
    ),
  )

  ipcMain.handle('dialog:savePack', async () => {
    const result = await dialog.showSaveDialog({
      title: '保存离线包',
      defaultPath: packFileName(),
      filters: [{ name: 'Allegro Pack', extensions: ['allegro-pack'] }],
    })
    return { ok: true as const, data: result.canceled ? null : (result.filePath ?? null) }
  })

  ipcMain.handle('dialog:saveExport', async () => {
    const result = await dialog.showSaveDialog({
      title: '保存导出 CSV',
      defaultPath: exportFileName(),
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    })
    return { ok: true as const, data: result.canceled ? null : (result.filePath ?? null) }
  })
}
