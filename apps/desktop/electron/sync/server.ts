import type { DatabaseSync } from 'node:sqlite'

import { MAX_ASSET_BYTES, syncChangesRequestSchema, syncManifestQuerySchema } from '@allegro/core'

import Fastify from 'fastify'
import type { FastifyInstance, FastifyRequest } from 'fastify'

import { ServiceError } from '../services/errors'
import { readAssetBytes, storeIncomingAsset } from './assetTransferService'
import { countUnresolvedConflicts } from './conflictStore'
import { getIdentity } from './identity'
import { applyIncomingChanges } from './incomingService'
import { buildManifest, latestLocalSeq } from './manifestService'
import { findPeerByToken, updatePeerState } from './peers'
import { pairDevice } from './pairService'
import { markPeerBlocked, markPeerSuccess } from './syncStatusService'

export const DEFAULT_SYNC_PORT = 9527
export const MAX_SYNC_PORT_ATTEMPTS = 20
/** 资产单图上限取 core `MAX_ASSET_BYTES`，再留 1MB 给请求头与 JSON 包装。 */
export const SYNC_BODY_LIMIT = MAX_ASSET_BYTES + 1024 * 1024

const TOKEN_STATUS: Record<string, number> = {
  TOKEN_INVALID: 401,
  TOKEN_EXPIRED: 401,
  TOKEN_USED: 401,
}

function peerTokenOf(request: FastifyRequest): string {
  const header = request.headers['x-peer-token']
  return (Array.isArray(header) ? header[0] : header) ?? ''
}

function checksumHeaderOf(request: FastifyRequest): string {
  const header = request.headers['x-checksum']
  return (Array.isArray(header) ? header[0] : header) ?? ''
}

function assetErrorStatus(code: string): number {
  if (code === 'PAYLOAD_TOO_LARGE') return 413
  if (code === 'CHECKSUM_MISMATCH') return 409
  if (code === 'ASSET_NOT_FOUND' || code === 'ENTITY_NOT_FOUND') return 404
  return 400
}

function parseSinceSeq(query: unknown): number | null {
  const raw = (query as Record<string, unknown> | null)?.since_seq
  if (raw === undefined || raw === '') return 0
  const value = Number(raw)
  return Number.isInteger(value) && value >= 0 ? value : null
}

/**
 * 构建 fastify 实例（不监听端口）。
 * `/pair` 之外的路由统一校验 `x-peer-token`；资产端点 5C 实现，暂返回 501。
 */
export function buildSyncServer(options: {
  db: DatabaseSync
  userDataDir?: string
  now?: () => Date
}): FastifyInstance {
  const app = Fastify({ logger: false, bodyLimit: SYNC_BODY_LIMIT })

  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => {
    done(null, body)
  })

  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'POST' && request.url.split('?')[0] === '/pair') return
    const token = peerTokenOf(request)
    if (!token || !findPeerByToken(options.db, token)) {
      return reply.code(401).send({ error: { code: 'TOKEN_INVALID', message: '缺少或无效的 x-peer-token' } })
    }
  })

  app.post('/pair', async (request, reply) => {
    try {
      return pairDevice(options.db, (request.body ?? {}) as Record<string, unknown>, options.now?.() ?? new Date())
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply
          .code(TOKEN_STATUS[error.code] ?? 400)
          .send({ error: { code: error.code, message: error.message } })
      }
      throw error
    }
  })

  app.get('/sync/manifest', async (request, reply) => {
    const sinceSeq = parseSinceSeq(request.query)
    const parsed = syncManifestQuerySchema.safeParse({ since_seq: sinceSeq ?? undefined })
    if (sinceSeq === null || !parsed.success) {
      return reply.code(400).send({ error: { code: 'INPUT_INVALID', message: 'since_seq 必须为非负整数' } })
    }
    const peer = findPeerByToken(options.db, peerTokenOf(request))
    if (!peer) return reply.code(401).send({ error: { code: 'TOKEN_INVALID', message: '配对已失效' } })

    return buildManifest(options.db, {
      localDeviceId: getIdentity(options.db).device_id,
      sinceSeq,
    })
  })

  app.post('/sync/changes', async (request, reply) => {
    const parsed = syncChangesRequestSchema.safeParse(request.body)
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'INPUT_INVALID', message: '同步请求体校验失败', details: parsed.error.issues },
      })
    }
    const peer = findPeerByToken(options.db, peerTokenOf(request))
    if (!peer) return reply.code(401).send({ error: { code: 'TOKEN_INVALID', message: '配对已失效' } })

    const now = (options.now?.() ?? new Date()).toISOString()
    const incoming = applyIncomingChanges(options.db, parsed.data.changes, {
      localDeviceId: getIdentity(options.db).device_id,
      peerDeviceId: peer.peer_device_id,
      now,
    })

    const receivedSeq = parsed.data.changes.reduce((max, change) => Math.max(max, change.seq), peer.last_received_seq)
    updatePeerState(options.db, peer.peer_device_id, { last_received_seq: receivedSeq, last_sync_at: now }, now)

    const unresolved = countUnresolvedConflicts(options.db)
    if (unresolved > 0) {
      markPeerBlocked(options.db, peer.peer_device_id, now)
    } else {
      markPeerSuccess(options.db, peer.peer_device_id, now)
    }

    return {
      accepted: incoming.accepted,
      applied: incoming.applied,
      conflicts: incoming.conflicts,
      latest_seq: latestLocalSeq(options.db),
      sync_status: unresolved > 0 ? 'blocked_by_conflict' : 'success',
    }
  })

  app.get('/sync/assets/:assetId', async (request, reply) => {
    if (!options.userDataDir) {
      return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: '同步服务缺少 userData 目录' } })
    }
    const assetId = String((request.params as { assetId?: string }).assetId ?? '')
    try {
      const { bytes, checksum } = readAssetBytes(options.db, options.userDataDir, assetId)
      return reply
        .header('content-type', 'application/octet-stream')
        .header('x-checksum', checksum)
        .send(Buffer.from(bytes))
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(assetErrorStatus(error.code)).send({ error: { code: error.code, message: error.message } })
      }
      throw error
    }
  })

  app.post('/sync/assets/:assetId', async (request, reply) => {
    if (!options.userDataDir) {
      return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: '同步服务缺少 userData 目录' } })
    }
    const body = request.body
    if (!(body instanceof Uint8Array)) {
      return reply.code(400).send({ error: { code: 'INPUT_INVALID', message: '请求体必须是二进制图片' } })
    }
    const checksum = checksumHeaderOf(request)
    if (checksum.length === 0) {
      return reply.code(400).send({ error: { code: 'INPUT_INVALID', message: '缺少 x-checksum 请求头' } })
    }
    const contentType = request.headers['content-type']
    try {
      return storeIncomingAsset(options.db, {
        userDataDir: options.userDataDir,
        assetId: String((request.params as { assetId?: string }).assetId ?? ''),
        bytes: body,
        expectedChecksum: checksum,
        contentType: typeof contentType === 'string' ? contentType.split(';')[0] : undefined,
        now: (options.now?.() ?? new Date()).toISOString(),
      })
    } catch (error) {
      if (error instanceof ServiceError) {
        return reply.code(assetErrorStatus(error.code)).send({ error: { code: error.code, message: error.message } })
      }
      throw error
    }
  })

  app.setNotFoundHandler((_request, reply) => {
    return reply.code(404).send({ error: { code: 'NOT_FOUND', message: '路由不存在' } })
  })

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ServiceError) {
      return reply.code(400).send({ error: { code: error.code, message: error.message } })
    }
    console.error('[sync] 未处理错误:', error)
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: '同步服务内部错误' } })
  })

  return app
}
