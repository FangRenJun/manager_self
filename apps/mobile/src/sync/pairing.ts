import type { MobileDb } from '../db/sqlite'
import { defaultFetch, postPair } from './client'
import type { FetchLike } from './client'
import { getIdentity } from './identity'
import type { MobileIdentity } from './identity'
import { upsertPairedPeer, writePeerEndpoint } from './peerState'
import type { MobilePeer } from './peerState'

/** 02 §8：配对二维码内容 `allegro-sync://<ip>:<port>?token=<one_time_token>&device=<desktop_id>`。 */
export const PAIR_SCHEME = 'allegro-sync'
export const PAIR_CODE_PATTERN = /^\d{6}$/

export interface PairScanPayload {
  ip: string
  port: number
  token: string
  desktopDeviceId: string | null
}

export interface PairOutcome {
  peer: MobilePeer
  endpoint: { ip: string; port: number }
  desktop_device_id: string
  desktop_name: string
  device_id: string
}

export class PairInputError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'PairInputError'
    this.code = code
  }
}

const IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const HOST_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*$/

function isValidIpv4(host: string): boolean {
  const match = IPV4_PATTERN.exec(host)
  if (!match) return false
  return match.slice(1).every((octet) => Number(octet) <= 255)
}

function parsePort(raw: string): number {
  if (!/^\d{1,5}$/.test(raw)) throw new PairInputError('PAIR_PAYLOAD_INVALID', `端口不合法：${raw}`)
  const port = Number(raw)
  if (port < 1 || port > 65_535) throw new PairInputError('PAIR_PAYLOAD_INVALID', `端口超出范围：${raw}`)
  return port
}

/** 手输 `ip:port`（也接受 `http://ip:port` 前缀，方便从调试日志整段粘贴）。 */
export function parseManualAddress(raw: string): { ip: string; port: number } {
  const text = raw.trim().replace(/^https?:\/\//i, '')
  const separator = text.lastIndexOf(':')
  if (separator <= 0 || separator === text.length - 1) {
    throw new PairInputError('PAIR_PAYLOAD_INVALID', '地址需为「IP:端口」格式')
  }
  const host = text.slice(0, separator).trim()
  const port = parsePort(text.slice(separator + 1).trim())
  const looksLikeIpv4 = /^\d+(?:\.\d+){3}$/.test(host)
  if (looksLikeIpv4 ? !isValidIpv4(host) : !HOST_PATTERN.test(host)) {
    throw new PairInputError('PAIR_PAYLOAD_INVALID', `主机地址不合法：${host}`)
  }
  return { ip: host, port }
}

export function assertPairCode(code: string): string {
  const text = code.trim()
  if (!PAIR_CODE_PATTERN.test(text)) throw new PairInputError('PAIR_CODE_INVALID', '配对码为 6 位数字')
  return text
}

/**
 * 解析扫码内容；`token` 必填，`device` 缺失时用 `/pair` 响应里的 `desktop_device_id`。
 * 解析失败一律抛 `PAIR_PAYLOAD_INVALID`，UI 提示重新扫码。
 */
export function parsePairScan(raw: string): PairScanPayload {
  const text = raw.trim()
  const prefix = `${PAIR_SCHEME}://`
  if (!text.toLowerCase().startsWith(prefix)) {
    throw new PairInputError('PAIR_PAYLOAD_INVALID', '二维码不是 Allegro 配对码')
  }

  const rest = text.slice(prefix.length)
  const queryIndex = rest.indexOf('?')
  const authority = queryIndex >= 0 ? rest.slice(0, queryIndex) : rest
  const query = queryIndex >= 0 ? rest.slice(queryIndex + 1) : ''

  const { ip, port } = parseManualAddress(authority)
  const params = new URLSearchParams(query)
  const token = (params.get('token') ?? '').trim()
  if (token.length === 0) throw new PairInputError('PAIR_PAYLOAD_INVALID', '配对码缺少 token')
  const desktopDeviceId = (params.get('device') ?? '').trim() || null

  return { ip, port, token, desktopDeviceId }
}

/**
 * 配对：`POST /pair` → 桌面返回 `peer_token`，随后本机写两处落点：
 * 1. `sync_state`（peer_token + 水位）；
 * 2. `app_settings['sync.peer_endpoints'][desktop_device_id] = { ip, port }`（「立即同步」据此连桌面）。
 * 桌面侧同一时刻只在 `sync_state` 里有本机 token，没有本机地址（移动端是 WebView 客户端、不监听端口）。
 */
export async function pairWithDesktop(
  db: MobileDb,
  input: {
    payload: PairScanPayload
    identity?: MobileIdentity
    deviceName?: string
    /** 可选：移动端自建服务时自报地址，桌面据此写自己的 `sync.peer_endpoints`。 */
    localEndpoint?: { ip: string; port: number } | null
    now?: string
    fetchImpl?: FetchLike
  },
): Promise<PairOutcome> {
  const now = input.now ?? new Date().toISOString()
  const identity = input.identity ?? (await getIdentity(db, now))
  const deviceName = (input.deviceName ?? identity.device_name ?? '').trim() || 'Mobile'

  const response = await postPair(
    `http://${input.payload.ip}:${input.payload.port}`,
    {
      token: input.payload.token,
      device_id: identity.device_id,
      device_name: deviceName,
      peer_endpoint: input.localEndpoint ?? null,
    },
    input.fetchImpl ?? defaultFetch(),
  )

  const desktopDeviceId = (response.desktop_device_id ?? input.payload.desktopDeviceId ?? '').trim()
  if (desktopDeviceId.length === 0) {
    throw new PairInputError('PAIR_PAYLOAD_INVALID', '桌面未返回 device_id')
  }

  const peer = await upsertPairedPeer(db, {
    deviceId: desktopDeviceId,
    deviceName: response.desktop_name ?? '',
    peerToken: response.peer_token,
    now,
  })
  const endpoint = { ip: input.payload.ip, port: input.payload.port }
  await writePeerEndpoint(db, desktopDeviceId, endpoint, now)

  return {
    peer,
    endpoint,
    desktop_device_id: desktopDeviceId,
    desktop_name: response.desktop_name ?? '',
    device_id: identity.device_id,
  }
}
