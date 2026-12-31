import type { ChangeLog, ConflictLog, SyncRunStatus, SyncChangesRequest } from '@allegro/core'

import type { AppliedChange } from './incomingService'
import type { SyncManifest } from './manifestService'

export const SYNC_TIMEOUT_MS = 10_000

export interface SyncPeerEndpoint {
  baseUrl: string
  peerToken: string
  peerDeviceId: string
}

export interface SyncChangesResponse {
  accepted: number
  applied: AppliedChange[]
  conflicts: ConflictLog[]
  latest_seq: number
  sync_status: SyncRunStatus
}

export class SyncHttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'SyncHttpError'
    this.status = status
    this.code = code
  }
}

async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(SYNC_TIMEOUT_MS) })
  if (!response.ok) {
    let code = 'SYNC_REQUEST_FAILED'
    let message = `HTTP ${response.status}`
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string } }
      code = body.error?.code ?? code
      message = body.error?.message ?? message
    } catch {
      // 非 JSON 错误体保持默认文案
    }
    throw new SyncHttpError(response.status, code, message)
  }
  return (await response.json()) as T
}

function authHeaders(peer: SyncPeerEndpoint): Record<string, string> {
  return { 'content-type': 'application/json', 'x-peer-token': peer.peerToken }
}

export async function fetchManifest(peer: SyncPeerEndpoint, sinceSeq: number): Promise<SyncManifest> {
  const url = `${peer.baseUrl.replace(/\/$/, '')}/sync/manifest?since_seq=${sinceSeq}`
  return requestJson<SyncManifest>(url, { method: 'GET', headers: authHeaders(peer) })
}

export async function postChanges(
  peer: SyncPeerEndpoint,
  body: SyncChangesRequest,
): Promise<SyncChangesResponse> {
  const url = `${peer.baseUrl.replace(/\/$/, '')}/sync/changes`
  return requestJson<SyncChangesResponse>(url, {
    method: 'POST',
    headers: authHeaders(peer),
    body: JSON.stringify(body),
  })
}

export interface DownloadedAsset {
  bytes: Uint8Array
  checksum: string
}

/** 拉取单张图片二进制（`octet-stream`），返回响应头 `x-checksum`。 */
export async function downloadAsset(
  peer: SyncPeerEndpoint,
  assetId: string,
  expectedChecksum?: string,
): Promise<DownloadedAsset> {
  const url = `${peer.baseUrl.replace(/\/$/, '')}/sync/assets/${encodeURIComponent(assetId)}`
  const response = await fetch(url, {
    method: 'GET',
    headers: { 'x-peer-token': peer.peerToken },
    signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
  })
  if (!response.ok) {
    let code = 'ASSET_NOT_FOUND'
    let message = `HTTP ${response.status}`
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string } }
      code = body.error?.code ?? code
      message = body.error?.message ?? message
    } catch {
      // 非 JSON 错误体保持默认文案
    }
    throw new SyncHttpError(response.status, code, message)
  }
  const bytes = new Uint8Array(await response.arrayBuffer())
  const header = response.headers.get('x-checksum') ?? ''
  return { bytes, checksum: header || expectedChecksum || '' }
}

export type { ChangeLog }
