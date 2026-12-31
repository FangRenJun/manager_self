import { ipcMain } from 'electron'

import type { DatabaseHandle } from '../db/connection'
import { getTemplate, listTemplates } from '../services/templateService'
import {
  applyTemplate,
  createTemplate,
  deleteTemplate,
  previewTemplateApply,
  updateTemplate,
} from '../services/templateWriteService'
import type { TemplateInput, TemplatePatch } from '../services/templateWriteService'
import { DESKTOP_DEVICE_ID } from './device'
import { wrap } from './result'

export function registerTemplateIpc(getDb: () => DatabaseHandle): void {
  ipcMain.handle('templates:list', () => wrap(() => listTemplates(getDb().db)))

  ipcMain.handle('templates:get', (_event, payload?: { templateId?: string }) =>
    wrap(() => getTemplate(getDb().db, String(payload?.templateId ?? ''))),
  )

  ipcMain.handle('templates:create', (_event, payload: { input: TemplateInput }) =>
    wrap(() => createTemplate(getDb().db, payload.input, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle('templates:update', (_event, payload: { templateId: string; patch: TemplatePatch }) =>
    wrap(() => updateTemplate(getDb().db, payload.templateId, payload.patch, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle('templates:delete', (_event, payload: { templateId: string }) =>
    wrap(() => {
      deleteTemplate(getDb().db, payload.templateId, DESKTOP_DEVICE_ID)
      return null
    }),
  )

  ipcMain.handle(
    'templates:preview',
    (_event, payload: { templateId: string; productIds: string[]; overwriteExisting?: boolean }) =>
      wrap(() =>
        previewTemplateApply(getDb().db, {
          templateId: payload.templateId,
          productIds: payload.productIds ?? [],
          overwriteExisting: Boolean(payload.overwriteExisting),
        }),
      ),
  )

  ipcMain.handle(
    'templates:apply',
    (_event, payload: { templateId: string; productIds: string[]; overwriteExisting?: boolean }) =>
      wrap(() =>
        applyTemplate(
          getDb().db,
          {
            templateId: payload.templateId,
            productIds: payload.productIds ?? [],
            overwriteExisting: Boolean(payload.overwriteExisting),
          },
          DESKTOP_DEVICE_ID,
        ),
      ),
  )
}
