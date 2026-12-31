import { hostname } from 'node:os'

import type { DatabaseSync } from 'node:sqlite'

import { DESKTOP_DEVICE_ID } from '../ipc/device'
import { ServiceError } from '../services/errors'
import { readSetting, writeSetting } from '../services/settingsService'

export interface SyncIdentity {
  device_id: string
  device_name: string
  created_at: string
}

export const IDENTITY_KEY = 'sync.identity'
export const DEVICE_NAME_MAX_LENGTH = 64

function defaultDeviceName(): string {
  const name = hostname().trim()
  return name.length > 0 ? name.slice(0, DEVICE_NAME_MAX_LENGTH) : 'Allegro Workbench'
}

/** 首次读取时生成并落库；之后只读。 */
export function getIdentity(db: DatabaseSync, now = new Date().toISOString()): SyncIdentity {
  const stored = readSetting<SyncIdentity>(db, IDENTITY_KEY)
  if (stored && typeof stored.device_id === 'string' && stored.device_id.length > 0) {
    return {
      device_id: stored.device_id,
      device_name: typeof stored.device_name === 'string' ? stored.device_name : '',
      created_at: typeof stored.created_at === 'string' ? stored.created_at : now,
    }
  }
  const identity: SyncIdentity = {
    device_id: DESKTOP_DEVICE_ID,
    device_name: defaultDeviceName(),
    created_at: now,
  }
  writeSetting(db, IDENTITY_KEY, identity, now)
  return identity
}

/** 只改显示名，不动 `device_id`（历史 `change_logs.device_id` 保持不变）。 */
export function renameDevice(db: DatabaseSync, name: string, now = new Date().toISOString()): SyncIdentity {
  const nextName = name.trim()
  if (nextName.length === 0) throw new ServiceError('INPUT_INVALID', '设备名不能为空')
  if (nextName.length > DEVICE_NAME_MAX_LENGTH) {
    throw new ServiceError('INPUT_INVALID', `设备名不能超过 ${DEVICE_NAME_MAX_LENGTH} 个字符`)
  }
  const current = getIdentity(db, now)
  const next: SyncIdentity = { ...current, device_name: nextName }
  writeSetting(db, IDENTITY_KEY, next, now)
  return next
}
