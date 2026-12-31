import { readSetting, writeSetting } from '../db/settings'
import type { MobileDb } from '../db/sqlite'

export interface MobileIdentity {
  device_id: string
  device_name: string
  created_at: string
}

export const IDENTITY_KEY = 'sync.identity'
export const DEVICE_NAME_MAX_LENGTH = 64

function randomHex(byteLength: number): string {
  const buffer = new Uint8Array(byteLength)
  crypto.getRandomValues(buffer)
  return [...buffer].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function defaultDeviceName(deviceId: string): string {
  return `手机 ${deviceId.slice(-4)}`
}

/**
 * 移动端本机身份：`app_settings['sync.identity']`（零 DDL，与桌面同 key）。
 * `device_id` 首次生成后恒定，改写 `change_logs.device_id` 会影响同步水位语义。
 */
export async function getIdentity(db: MobileDb, now = new Date().toISOString()): Promise<MobileIdentity> {
  const stored = await readSetting<MobileIdentity>(db, IDENTITY_KEY)
  if (stored && typeof stored.device_id === 'string' && stored.device_id.length > 0) {
    return {
      device_id: stored.device_id,
      device_name: typeof stored.device_name === 'string' ? stored.device_name : '',
      created_at: typeof stored.created_at === 'string' ? stored.created_at : now,
    }
  }

  const deviceId = `dev_mobile_${randomHex(4)}`
  const identity: MobileIdentity = {
    device_id: deviceId,
    device_name: defaultDeviceName(deviceId),
    created_at: now,
  }
  await writeSetting(db, IDENTITY_KEY, identity, now)
  return identity
}

export async function renameDevice(
  db: MobileDb,
  name: string,
  now = new Date().toISOString(),
): Promise<MobileIdentity> {
  const nextName = name.trim()
  if (nextName.length === 0) throw new Error('设备名不能为空')
  if (nextName.length > DEVICE_NAME_MAX_LENGTH) {
    throw new Error(`设备名不能超过 ${DEVICE_NAME_MAX_LENGTH} 个字符`)
  }
  const current = await getIdentity(db, now)
  const next: MobileIdentity = { ...current, device_name: nextName }
  await writeSetting(db, IDENTITY_KEY, next, now)
  return next
}
