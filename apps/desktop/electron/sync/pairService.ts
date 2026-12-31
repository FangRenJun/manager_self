import { randomBytes } from 'node:crypto'

import type { DatabaseSync } from 'node:sqlite'

import { ServiceError } from '../services/errors'
import { getIdentity } from './identity'
import { consumePairToken } from './pairingService'
import { upsertPeer } from './peers'
import { writePeerEndpoint } from './peerEndpoints'

export interface PairRequest {
  token?: unknown
  device_id?: unknown
  device_name?: unknown
  /** 可选：移动端自报的可访问地址（WebView 客户端通常没有，只有自建服务时才传）。 */
  peer_endpoint?: unknown
}

export interface PairResponse {
  peer_token: string
  desktop_device_id: string
  desktop_name: string
}

const PEER_NAME_MAX_LENGTH = 64

function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** `POST /pair` 的业务实现：一次性 token → 生成 peer token → upsert `sync_state`。 */
export function pairDevice(db: DatabaseSync, request: PairRequest, now = new Date()): PairResponse {
  const token = textOf(request.token)
  if (token.length === 0) throw new ServiceError('INPUT_INVALID', '缺少配对码')
  const deviceId = textOf(request.device_id)
  if (deviceId.length === 0) throw new ServiceError('INPUT_INVALID', '缺少 device_id')
  const deviceName = (textOf(request.device_name) || 'Mobile').slice(0, PEER_NAME_MAX_LENGTH)

  const consumed = consumePairToken(db, token, now.getTime())
  if (!consumed.ok) {
    const message =
      consumed.code === 'TOKEN_EXPIRED'
        ? '配对码已过期，请重新生成'
        : consumed.code === 'TOKEN_USED'
          ? '配对码已被使用，请重新生成'
          : '配对码无效或已撤销'
    throw new ServiceError(consumed.code, message)
  }

  const peerToken = randomBytes(32).toString('hex')
  upsertPeer(db, { deviceId, deviceName, peerToken, now: now.toISOString() })

  // 可选落点：对端自报地址时写 `app_settings['sync.peer_endpoints']`，桌面「立即同步」据此主动连对端。
  const endpoint = parseEndpoint(request.peer_endpoint)
  if (endpoint) writePeerEndpoint(db, deviceId, endpoint)

  const identity = getIdentity(db, now.toISOString())
  return {
    peer_token: peerToken,
    desktop_device_id: identity.device_id,
    desktop_name: identity.device_name,
  }
}

function parseEndpoint(value: unknown): { ip: string; port: number } | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as { ip?: unknown; port?: unknown }
  const ip = textOf(candidate.ip)
  const port = Number(candidate.port)
  if (ip.length === 0 || !Number.isInteger(port) || port < 1 || port > 65_535) return null
  return { ip, port }
}
