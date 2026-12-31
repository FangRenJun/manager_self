import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { getIdentity, renameDevice } from '../electron/sync/identity'
import {
  PAIR_TOKEN_TTL_MS,
  consumePairToken,
  generatePairToken,
  listPairTokens,
  revokeAllPairTokens,
  revokePairToken,
} from '../electron/sync/pairingService'
import { listPeers, removePeer } from '../electron/sync/peers'
import { pairDevice } from '../electron/sync/pairService'
import { buildSyncServer } from '../electron/sync/server'
import { startSyncServer } from '../electron/sync/runtime'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
let dir = ''
let db: DatabaseSync
const NOW = Date.parse('2026-01-01T00:00:00.000Z')

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-sync-'))
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('COMMIT')
  db.exec('PRAGMA user_version = 3')
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  db.exec('DELETE FROM change_log_peer_state')
  db.exec('DELETE FROM sync_state')
  db.exec('DELETE FROM app_settings')
})

describe('设备身份', () => {
  it('首次读取生成 dev_desktop_01 与主机名，改名后持久化且 device_id 不变', () => {
    const created = getIdentity(db, '2026-01-01T00:00:00.000Z')
    expect(created.device_id).toBe('dev_desktop_01')
    expect(created.device_name.length).toBeGreaterThan(0)

    const renamed = renameDevice(db, '  工作台 i7  ', '2026-01-02T00:00:00.000Z')
    expect(renamed.device_name).toBe('工作台 i7')
    expect(renamed.device_id).toBe(created.device_id)
    expect(getIdentity(db).device_name).toBe('工作台 i7')
  })

  it('空设备名与超长设备名被拒绝', () => {
    expect(() => renameDevice(db, '   ')).toThrowError(/设备名不能为空/)
    expect(() => renameDevice(db, 'x'.repeat(65))).toThrowError(/64/)
  })
})

describe('一次性配对码', () => {
  it('生成 6 位数字码且 TTL 为 5 分钟', () => {
    const token = generatePairToken(db, NOW)
    expect(token.token).toMatch(/^[0-9]{6}$/)
    expect(Date.parse(token.expires_at) - NOW).toBe(PAIR_TOKEN_TTL_MS)
    expect(token.used_at).toBeNull()
    expect(listPairTokens(db, NOW)).toHaveLength(1)
  })

  it('一次消费：第二次返回 TOKEN_USED，未知与撤销返回 TOKEN_INVALID', () => {
    const token = generatePairToken(db, NOW).token
    expect(consumePairToken(db, token, NOW + 1000).ok).toBe(true)
    expect(consumePairToken(db, token, NOW + 2000)).toEqual({ ok: false, code: 'TOKEN_USED' })
    expect(consumePairToken(db, '000000', NOW)).toEqual({ ok: false, code: 'TOKEN_INVALID' })

    const other = generatePairToken(db, NOW).token
    expect(revokePairToken(db, other, NOW)).toBe(true)
    expect(consumePairToken(db, other, NOW)).toEqual({ ok: false, code: 'TOKEN_INVALID' })
  })

  it('过期返回 TOKEN_EXPIRED，读取时清理过期项；全部撤销清空', () => {
    const token = generatePairToken(db, NOW).token
    expect(consumePairToken(db, token, NOW + PAIR_TOKEN_TTL_MS + 1)).toEqual({ ok: false, code: 'TOKEN_EXPIRED' })
    expect(listPairTokens(db, NOW + PAIR_TOKEN_TTL_MS + 1)).toHaveLength(0)

    const first = generatePairToken(db, NOW).token
    const second = generatePairToken(db, NOW).token
    expect(first).not.toBe(second)
    expect(revokeAllPairTokens(db, NOW)).toBe(2)
    expect(listPairTokens(db, NOW)).toHaveLength(0)
  })
})

describe('配对服务', () => {
  it('有效配对码换 32 字节 peer_token 并落 sync_state', () => {
    const token = generatePairToken(db, NOW).token
    const result = pairDevice(
      db,
      { token, device_id: 'dev_mobile_01', device_name: 'My Phone' },
      new Date(NOW),
    )
    expect(result.peer_token).toMatch(/^[0-9a-f]{64}$/)
    expect(result.desktop_device_id).toBe('dev_desktop_01')

    const peers = listPeers(db)
    expect(peers).toHaveLength(1)
    expect(peers[0]).toMatchObject({
      peer_device_id: 'dev_mobile_01',
      peer_name: 'My Phone',
      sync_status: 'idle',
      last_sent_seq: 0,
      last_received_seq: 0,
    })
  })

  it('过期/已用配对码分别抛 TOKEN_EXPIRED / TOKEN_USED', () => {
    const token = generatePairToken(db, NOW).token
    expect(() =>
      pairDevice(db, { token, device_id: 'dev_mobile_01' }, new Date(NOW + PAIR_TOKEN_TTL_MS + 1)),
    ).toThrowError(/过期/)

    const fresh = generatePairToken(db, NOW).token
    pairDevice(db, { token: fresh, device_id: 'dev_mobile_01' }, new Date(NOW))
    expect(() => pairDevice(db, { token: fresh, device_id: 'dev_mobile_02' }, new Date(NOW))).toThrowError(/已被使用/)
  })

  it('改名后配对响应与 peer 列表显示新名称；移除 peer 后行消失', () => {
    renameDevice(db, '工作室主机', '2026-01-01T00:00:00.000Z')
    const token = generatePairToken(db, NOW).token
    const result = pairDevice(db, { token, device_id: 'dev_mobile_01' }, new Date(NOW))
    expect(result.desktop_name).toBe('工作室主机')

    removePeer(db, 'dev_mobile_01')
    expect(listPeers(db)).toHaveLength(0)
    expect(() => removePeer(db, 'dev_mobile_01')).toThrowError(/未找到已配对设备/)
  })
})

describe('同步服务路由（fastify inject）', () => {
  it('POST /pair 成功；复用同一配对码 401 TOKEN_USED；未知 token 401 TOKEN_INVALID', async () => {
    const app = buildSyncServer({ db })
    const token = generatePairToken(db, Date.now()).token

    const ok = await app.inject({ method: 'POST', url: '/pair', payload: { token, device_id: 'dev_mobile_01', device_name: 'Phone' } })
    expect(ok.statusCode).toBe(200)
    const body = ok.json() as { peer_token: string; desktop_device_id: string }
    expect(body.peer_token).toMatch(/^[0-9a-f]{64}$/)
    expect(body.desktop_device_id).toBe('dev_desktop_01')

    const reuse = await app.inject({ method: 'POST', url: '/pair', payload: { token, device_id: 'dev_mobile_02' } })
    expect(reuse.statusCode).toBe(401)
    expect((reuse.json() as { error: { code: string } }).error.code).toBe('TOKEN_USED')

    const unknown = await app.inject({ method: 'POST', url: '/pair', payload: { token: '999999', device_id: 'dev_mobile_03' } })
    expect(unknown.statusCode).toBe(401)
    expect((unknown.json() as { error: { code: string } }).error.code).toBe('TOKEN_INVALID')

    await app.close()
  })

  it('除 /pair 外缺 x-peer-token 返回 401；带 peer token 可读 manifest', async () => {
    const app = buildSyncServer({ db })
    const token = generatePairToken(db, Date.now()).token
    const paired = await app.inject({ method: 'POST', url: '/pair', payload: { token, device_id: 'dev_mobile_01' } })
    const peerToken = (paired.json() as { peer_token: string }).peer_token

    const anonymous = await app.inject({ method: 'GET', url: '/sync/manifest?since_seq=0' })
    expect(anonymous.statusCode).toBe(401)
    expect((anonymous.json() as { error: { code: string } }).error.code).toBe('TOKEN_INVALID')

    const authorized = await app.inject({
      method: 'GET',
      url: '/sync/manifest?since_seq=0',
      headers: { 'x-peer-token': peerToken },
    })
    expect(authorized.statusCode).toBe(200)
    expect(authorized.json()).toMatchObject({ latest_seq: 0, changes: [], unresolved_conflict_count: 0 })

    await app.close()
  })

  it('多 peer 各自独立：撤销其一后该 token 失效，另一台仍可访问', async () => {
    const app = buildSyncServer({ db })
    const tokenA = generatePairToken(db, Date.now()).token
    const tokenB = generatePairToken(db, Date.now()).token
    const a = await app.inject({ method: 'POST', url: '/pair', payload: { token: tokenA, device_id: 'dev_mobile_a', device_name: 'A' } })
    const b = await app.inject({ method: 'POST', url: '/pair', payload: { token: tokenB, device_id: 'dev_mobile_b', device_name: 'B' } })
    const peerTokenA = (a.json() as { peer_token: string }).peer_token
    const peerTokenB = (b.json() as { peer_token: string }).peer_token
    expect(listPeers(db)).toHaveLength(2)

    removePeer(db, 'dev_mobile_a')

    const revoked = await app.inject({
      method: 'GET',
      url: '/sync/manifest',
      headers: { 'x-peer-token': peerTokenA },
    })
    expect(revoked.statusCode).toBe(401)

    const alive = await app.inject({
      method: 'GET',
      url: '/sync/manifest',
      headers: { 'x-peer-token': peerTokenB },
    })
    expect(alive.statusCode).toBe(200)
    expect(listPeers(db).map((peer) => peer.peer_device_id)).toEqual(['dev_mobile_b'])

    await app.close()
  })
})

describe('动态端口', () => {
  it('首选端口被占用时顺延到下一个可用端口', async () => {
    const blocker = createServer()
    await new Promise<void>((resolve, reject) => {
      blocker.once('error', reject)
      blocker.listen(0, '0.0.0.0', () => resolve())
    })
    const blockedPort = (blocker.address() as { port: number }).port

    const runtime = await startSyncServer({ db, broadcast: false, preferredPort: blockedPort })
    try {
      expect(runtime.port).not.toBe(blockedPort)
      expect(runtime.port).toBeGreaterThan(blockedPort)
    } finally {
      await runtime.close()
      await new Promise<void>((resolve) => blocker.close(() => resolve()))
    }
  })
})
