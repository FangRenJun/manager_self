import type { ChangeLog, ConflictLog, SyncChangesRequest, SyncRunStatus } from '@allegro/core/web'

/** 与桌面 `electron/sync/client.ts` 同口径：10 秒超时、失败不重试、错误体 `{ error: { code, message } }`。 */
export const SYNC_TIMEOUT_MS = 10_000

export interface MobileSyncPeer {
  baseUrl: string
  peerToken: string
  peerDeviceId: string
}

export interface SyncManifestAsset {
  asset_id: string
  product_id: string
  url: string | null
  checksum: string | null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
  deleted_at: string | null
}

export interface SyncManifest {
  device_id: string
  latest_seq: number
  unresolved_conflict_count: number
  changes: ChangeLog[]
  assets: SyncManifestAsset[]
}

export interface SyncChangesResponse {
  accepted: number
  applied: Array<{ entity_type: ChangeLog['entity_type']; entity_id: string; field: string; from: 'remote' }>
  conflicts: ConflictLog[]
  latest_seq: number
  sync_status: SyncRunStatus
}

export interface PairResponse {
  peer_token: string
  desktop_device_id: string
  desktop_name: string
}

export class MobileSyncError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, message: string, status = 0) {
    super(message)
    this.name = 'MobileSyncError'
    this.code = code
    this.status = status
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export function defaultFetch(): FetchLike {
  return (input, init) => fetch(input, init)
}

async function readError(response: Response): Promise<MobileSyncError> {
  let code = 'SYNC_REQUEST_FAILED'
  let message = `HTTP ${response.status}`
  try {
    const body = (await response.json()) as { error?: { code?: string; message?: string } }
    code = body.error?.code ?? code
    message = body.error?.message ?? message
  } catch {
    // 非 JSON 错误体保持默认文案
  }
  return new MobileSyncError(code, message, response.status)
}

async function requestJson<T>(fetchImpl: FetchLike, url: string, init: RequestInit): Promise<T> {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) })
  if (!response.ok) throw await readError(response)
  return (await response.json()) as T
}

function authHeaders(peer: MobileSyncPeer): Record<string, string> {
  return { 'content-type': 'application/json', 'x-peer-token': peer.peerToken }
}

function trimBaseUrl(peer: MobileSyncPeer): string {
  return peer.baseUrl.replace(/\/$/, '')
}

export async function fetchManifest(
  peer: MobileSyncPeer,
  sinceSeq: number,
  fetchImpl: FetchLike = defaultFetch(),
): Promise<SyncManifest> {
  const url = `${trimBaseUrl(peer)}/sync/manifest?since_seq=${sinceSeq}`
  return requestJson<SyncManifest>(fetchImpl, url, { method: 'GET', headers: authHeaders(peer) })
}

export async function postChanges(
  peer: MobileSyncPeer,
  body: SyncChangesRequest,
  fetchImpl: FetchLike = defaultFetch(),
): Promise<SyncChangesResponse> {
  const url = `${trimBaseUrl(peer)}/sync/changes`
  return requestJson<SyncChangesResponse>(fetchImpl, url, {
    method: 'POST',
    headers: authHeaders(peer),
    body: JSON.stringify(body),
  })
}

export async function postPair(
  baseUrl: string,
  body: {
    token: string
    device_id: string
    device_name: string
    peer_endpoint?: { ip: string; port: number } | null
  },
  fetchImpl: FetchLike = defaultFetch(),
): Promise<PairResponse> {
  const url = `${baseUrl.replace(/\/$/, '')}/pair`
  return requestJson<PairResponse>(fetchImpl, url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}
