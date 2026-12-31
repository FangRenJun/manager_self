import { describe, expect, it } from 'vitest'

import { resolvePeer, readPeerEndpoints, readPeer } from '../src/sync/peerState'
import {
  PairInputError,
  assertPairCode,
  pairWithDesktop,
  parseManualAddress,
  parsePairScan,
} from '../src/sync/pairing'
import { getIdentity } from '../src/sync/identity'
import { createReadyDb } from './helpers/nodeDb'

describe('T170 扫码串解析', () => {
  it('解析 allegro-sync:// 二维码内容', () => {
    const payload = parsePairScan(
      'allegro-sync://192.168.1.20:9527?token=123456&device=dev_desktop_01',
    )
    expect(payload).toEqual({ ip: '192.168.1.20', port: 9527, token: '123456', desktopDeviceId: 'dev_desktop_01' })
  })

  it('device 缺省时为空，token 必需', () => {
    expect(parsePairScan('allegro-sync://10.0.0.8:8000?token=000111').desktopDeviceId).toBeNull()
    expect(() => parsePairScan('allegro-sync://10.0.0.8:8000?device=dev_desktop_01')).toThrow(/token/)
  })

  it('拒绝非本应用二维码与非法端口', () => {
    expect(() => parsePairScan('https://example.com/pair?token=1')).toThrow(/不是 Allegro 配对码/)
    expect(() => parsePairScan('allegro-sync://10.0.0.8:0?token=1')).toThrow(/端口超出范围/)
    expect(() => parsePairScan('allegro-sync://10.0.0.8?token=1')).toThrow(/IP:端口/)
  })

  it('手输地址与配对码校验', () => {
    expect(parseManualAddress('192.168.1.20:9527')).toEqual({ ip: '192.168.1.20', port: 9527 })
    expect(parseManualAddress(' http://127.0.0.1:9527 ')).toEqual({ ip: '127.0.0.1', port: 9527 })
    expect(() => parseManualAddress('192.168.1.20')).toThrow(PairInputError)
    expect(() => parseManualAddress('999.1.1.1:9527')).toThrow(/主机地址不合法/)
    expect(assertPairCode(' 123456 ')).toBe('123456')
    expect(() => assertPairCode('12345')).toThrow(/6 位数字/)
  })
})

describe('T171 配对写入两侧落点（移动端持久化）', () => {
  it('POST /pair 成功后写 sync_state 与 app_settings[sync.peer_endpoints]', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db, '2026-01-01T00:00:00.000Z')
      expect(identity.device_id).toMatch(/^dev_mobile_[0-9a-f]{8}$/)

      const calls: Array<{ url: string; body: unknown }> = []
      const fetchImpl = async (url: string, init?: RequestInit) => {
        calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) as unknown })
        return new Response(
          JSON.stringify({
            peer_token: 'peer-token-abc',
            desktop_device_id: 'dev_desktop_01',
            desktop_name: 'MacBook Pro',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }

      const outcome = await pairWithDesktop(db, {
        payload: { ip: '192.168.1.20', port: 9527, token: '123456', desktopDeviceId: null },
        identity,
        now: '2026-01-01T00:00:00.000Z',
        fetchImpl,
      })

      expect(calls[0].url).toBe('http://192.168.1.20:9527/pair')
      expect(calls[0].body).toEqual({
        token: '123456',
        device_id: identity.device_id,
        device_name: identity.device_name,
        peer_endpoint: null,
      })
      expect(outcome.endpoint).toEqual({ ip: '192.168.1.20', port: 9527 })
      expect(outcome.desktop_device_id).toBe('dev_desktop_01')

      const peer = await readPeer(db, 'dev_desktop_01')
      expect(peer).toMatchObject({
        peer_device_id: 'dev_desktop_01',
        peer_name: 'MacBook Pro',
        peer_token: 'peer-token-abc',
        last_sent_seq: 0,
        last_received_seq: 0,
        sync_status: 'idle',
      })
      expect(await readPeerEndpoints(db)).toEqual({ dev_desktop_01: { ip: '192.168.1.20', port: 9527 } })
      expect(await resolvePeer(db, 'dev_desktop_01')).toEqual({
        baseUrl: 'http://192.168.1.20:9527',
        peerToken: 'peer-token-abc',
        peerDeviceId: 'dev_desktop_01',
      })
    } finally {
      close()
    }
  })

  it('重新配对覆盖 token / 地址但保留水位', async () => {
    const { db, close } = await createReadyDb()
    try {
      const identity = await getIdentity(db)
      const respond = (token: string) => async () =>
        new Response(
          JSON.stringify({ peer_token: token, desktop_device_id: 'dev_desktop_01', desktop_name: '桌面' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )

      await pairWithDesktop(db, {
        payload: { ip: '10.0.0.2', port: 9527, token: '111111', desktopDeviceId: null },
        identity,
        fetchImpl: respond('token-1') as never,
      })
      await db.run("UPDATE sync_state SET last_sent_seq = 12, last_received_seq = 34 WHERE peer_device_id = 'dev_desktop_01'")
      await pairWithDesktop(db, {
        payload: { ip: '10.0.0.9', port: 9600, token: '222222', desktopDeviceId: null },
        identity,
        fetchImpl: respond('token-2') as never,
      })

      const peer = await readPeer(db, 'dev_desktop_01')
      expect(peer?.peer_token).toBe('token-2')
      expect(peer?.last_sent_seq).toBe(12)
      expect(peer?.last_received_seq).toBe(34)
      expect((await readPeerEndpoints(db)).dev_desktop_01).toEqual({ ip: '10.0.0.9', port: 9600 })
    } finally {
      close()
    }
  })

  it('桌面 /pair 报错时原样抛出 code 与文案', async () => {
    const { db, close } = await createReadyDb()
    try {
      const fetchImpl = async () =>
        new Response(JSON.stringify({ error: { code: 'TOKEN_USED', message: '配对码已被使用，请重新生成' } }), {
          status: 401,
          headers: { 'content-type': 'application/json' },
        })

      await expect(
        pairWithDesktop(db, {
          payload: { ip: '10.0.0.2', port: 9527, token: '111111', desktopDeviceId: null },
          fetchImpl: fetchImpl as never,
        }),
      ).rejects.toMatchObject({ code: 'TOKEN_USED', status: 401 })
      expect(await readPeerEndpoints(db)).toEqual({})
    } finally {
      close()
    }
  })
})
