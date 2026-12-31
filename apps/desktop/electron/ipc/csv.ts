import { writeFileSync } from 'node:fs'

import { dialog, ipcMain } from 'electron'

import { buildImportErrorReportCsv } from '@allegro/core/csv'
import type { ImportRowIssue } from '@allegro/core/csv'

import type { DatabaseHandle } from '../db/connection'
import { commitImport, inspectCsv, previewImport } from '../services/csvImportService'
import type { CsvSourceInput } from '../services/csvImportService'
import { deleteMapping, listMappings, saveMapping } from '../services/mappingService'
import type { MappingInput } from '../services/mappingService'
import { DESKTOP_DEVICE_ID } from './device'
import { wrap, wrapAsync } from './result'

type InspectPayload = { filePath: string; delimiter?: CsvSourceInput['delimiter'] }
type PreviewPayload = CsvSourceInput & { limit?: number }

export function registerCsvIpc(getDb: () => DatabaseHandle): void {
  ipcMain.handle('csv:inspect', (_event, payload: InspectPayload) =>
    wrap(() =>
      inspectCsv({
        filePath: String(payload.filePath ?? ''),
        delimiter: payload.delimiter,
      }),
    ),
  )

  ipcMain.handle('csv:previewImport', (_event, payload: PreviewPayload) =>
    wrap(() =>
      previewImport(getDb().db, {
        filePath: String(payload.filePath ?? ''),
        delimiter: payload.delimiter,
        fieldMap: payload.fieldMap ?? {},
        applyTemplateId: payload.applyTemplateId ?? null,
        limit: payload.limit,
      }),
    ),
  )

  ipcMain.handle('csv:commitImport', (_event, payload: PreviewPayload) =>
    wrapAsync(() =>
      commitImport(
        getDb().db,
        {
          filePath: String(payload.filePath ?? ''),
          delimiter: payload.delimiter,
          fieldMap: payload.fieldMap ?? {},
          applyTemplateId: payload.applyTemplateId ?? null,
        },
        DESKTOP_DEVICE_ID,
      ),
    ),
  )

  ipcMain.handle(
    'csv:saveErrorReport',
    (_event, payload: { filePath: string; issues: ImportRowIssue[] }) =>
      wrap(() => {
        const csv = buildImportErrorReportCsv(payload.issues ?? [])
        writeFileSync(String(payload.filePath), csv, 'utf8')
        return null
      }),
  )

  ipcMain.handle('mappings:list', () => wrap(() => listMappings(getDb().db)))

  ipcMain.handle('mappings:save', (_event, payload: { input: MappingInput }) =>
    wrap(() => saveMapping(getDb().db, payload.input)),
  )

  ipcMain.handle('mappings:delete', (_event, payload: { mappingId: string }) =>
    wrap(() => {
      deleteMapping(getDb().db, String(payload.mappingId ?? ''))
      return null
    }),
  )

  ipcMain.handle('dialog:openCsv', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择 CSV 文件',
      filters: [{ name: 'CSV', extensions: ['csv'] }],
      properties: ['openFile'],
    })
    return { ok: true as const, data: result.canceled ? null : (result.filePaths[0] ?? null) }
  })

  ipcMain.handle('dialog:saveCsv', async (_event, payload?: { defaultPath?: string }) => {
    const result = await dialog.showSaveDialog({
      title: '保存 CSV',
      defaultPath: payload?.defaultPath,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    })
    return { ok: true as const, data: result.canceled ? null : (result.filePath ?? null) }
  })
}
