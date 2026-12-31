import { ipcMain } from 'electron'

import type { DatabaseHandle } from '../db/connection'
import { listProfiles } from '../services/profileService'
import type { ProfileType } from '../services/profileService'
import { createProfile, deleteProfile, updateProfile } from '../services/profileWriteService'
import type { ProfileInput } from '../services/profileWriteService'
import { DESKTOP_DEVICE_ID } from './device'
import { wrap } from './result'

function parseType(value: unknown): ProfileType {
  return value === 'responsible' ? 'responsible' : 'manufacturer'
}

export function registerProfileIpc(getDb: () => DatabaseHandle): void {
  ipcMain.handle('profiles:list', (_event, payload?: { type?: ProfileType }) =>
    wrap(() => listProfiles(getDb().db, parseType(payload?.type))),
  )

  ipcMain.handle(
    'profiles:create',
    (_event, payload: { type?: ProfileType; input: ProfileInput }) =>
      wrap(() => createProfile(getDb().db, parseType(payload?.type), payload.input, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle(
    'profiles:update',
    (_event, payload: { type?: ProfileType; profileId: string; patch: Partial<ProfileInput> }) =>
      wrap(() =>
        updateProfile(getDb().db, parseType(payload?.type), payload.profileId, payload.patch, DESKTOP_DEVICE_ID),
      ),
  )

  ipcMain.handle('profiles:delete', (_event, payload: { type?: ProfileType; profileId: string }) =>
    wrap(() => {
      deleteProfile(getDb().db, parseType(payload?.type), payload.profileId, DESKTOP_DEVICE_ID)
      return null
    }),
  )
}
