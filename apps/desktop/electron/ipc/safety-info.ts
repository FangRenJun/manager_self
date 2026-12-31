import { ipcMain } from 'electron'

import type { DatabaseHandle } from '../db/connection'
import {
  createSafetyInfoTemplate,
  deleteSafetyInfoTemplate,
  getSafetyInfoTemplate,
  listSafetyInfoTemplates,
  updateSafetyInfoTemplate,
} from '../services/safetyInfoService'
import type { SafetyInfoInput } from '../services/safetyInfoService'
import { DESKTOP_DEVICE_ID } from './device'
import { wrap } from './result'

export function registerSafetyInfoIpc(getDb: () => DatabaseHandle): void {
  ipcMain.handle('safetyInfo:list', () => wrap(() => listSafetyInfoTemplates(getDb().db)))

  ipcMain.handle('safetyInfo:get', (_event, payload?: { templateId?: string }) =>
    wrap(() => getSafetyInfoTemplate(getDb().db, String(payload?.templateId ?? ''))),
  )

  ipcMain.handle('safetyInfo:create', (_event, payload: { input: SafetyInfoInput }) =>
    wrap(() => createSafetyInfoTemplate(getDb().db, payload.input, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle(
    'safetyInfo:update',
    (_event, payload: { templateId: string; patch: Partial<SafetyInfoInput> }) =>
      wrap(() => updateSafetyInfoTemplate(getDb().db, payload.templateId, payload.patch, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle('safetyInfo:delete', (_event, payload: { templateId: string }) =>
    wrap(() => {
      deleteSafetyInfoTemplate(getDb().db, payload.templateId, DESKTOP_DEVICE_ID)
      return null
    }),
  )
}
