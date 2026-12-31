import { describe, expect, it, vi } from 'vitest'

import {
  SCAN_FAILURE_MESSAGES,
  probeScanner,
  scanPairCode,
} from '../src/sync/scanner'
import type { ScannerPort } from '../src/sync/scanner'
import { parsePairScan } from '../src/sync/pairing'

const VALID_QR = 'allegro-sync://192.168.1.20:9527?token=123456&device=dev_desktop_01'

function makePort(overrides: Partial<ScannerPort> = {}): ScannerPort {
  return {
    isNativePlatform: async () => true,
    isSupported: async () => true,
    ensurePermission: async () => 'granted',
    scanQrCode: async () => [VALID_QR],
    ...overrides,
  }
}

describe('T177 扫码入口探测', () => {
  it('非原生平台（vite dev 浏览器）→ 不可用，配对页隐藏扫一扫', async () => {
    const probe = await probeScanner(makePort({ isNativePlatform: async () => false }))
    expect(probe).toEqual({
      available: false,
      reason: 'NOT_NATIVE',
      message: SCAN_FAILURE_MESSAGES.NOT_NATIVE,
    })
  })

  it('原生但设备不支持 → UNSUPPORTED；原生且支持 → 可用', async () => {
    expect(await probeScanner(makePort({ isSupported: async () => false }))).toMatchObject({
      available: false,
      reason: 'UNSUPPORTED',
    })
    expect(await probeScanner(makePort())).toEqual({ available: true })
  })

  it('探测阶段插件抛错按不支持处理，不让配对页崩掉', async () => {
    const probe = await probeScanner(makePort({ isSupported: async () => { throw new Error('boom') } }))
    expect(probe.available).toBe(false)
    expect(probe.reason).toBe('UNSUPPORTED')
    expect(probe.message).toContain('boom')
  })
})

describe('T178 扫码结果复用配对解析链路', () => {
  it('扫到合法配对码 → payload 与 parsePairScan 一致', async () => {
    const outcome = await scanPairCode(makePort())
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.raw).toBe(VALID_QR)
    expect(outcome.payload).toEqual(parsePairScan(VALID_QR))
    expect(outcome.payload).toEqual({
      ip: '192.168.1.20',
      port: 9527,
      token: '123456',
      desktopDeviceId: 'dev_desktop_01',
    })
  })

  it('多个识别结果时取第一个非空值，并 trim 两侧空白', async () => {
    const outcome = await scanPairCode(makePort({ scanQrCode: async () => ['  ', ` ${VALID_QR} `, 'x'] }))
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.raw).toBe(VALID_QR)
  })

  it('环境不支持时不触碰权限与扫码', async () => {
    const ensurePermission = vi.fn(async () => 'granted' as const)
    const scanQrCode = vi.fn(async () => [VALID_QR])
    const outcome = await scanPairCode(makePort({ isNativePlatform: async () => false, ensurePermission, scanQrCode }))
    expect(outcome).toMatchObject({ ok: false, reason: 'NOT_NATIVE' })
    expect(ensurePermission).not.toHaveBeenCalled()
    expect(scanQrCode).not.toHaveBeenCalled()
  })
})

describe('T179 相机权限被拒', () => {
  it('返回 PERMISSION_DENIED 且不发起扫码', async () => {
    const scanQrCode = vi.fn(async () => [VALID_QR])
    const outcome = await scanPairCode(makePort({ ensurePermission: async () => 'denied', scanQrCode }))
    expect(outcome).toEqual({
      ok: false,
      reason: 'PERMISSION_DENIED',
      message: SCAN_FAILURE_MESSAGES.PERMISSION_DENIED,
    })
    expect(scanQrCode).not.toHaveBeenCalled()
  })
})

describe('T180 未识别到二维码', () => {
  it('空数组与全空白结果都算未识别（原生扫码页取消同样走这里）', async () => {
    for (const barcodes of [[], ['   '], ['']]) {
      const outcome = await scanPairCode(makePort({ scanQrCode: async () => barcodes }))
      expect(outcome).toMatchObject({ ok: false, reason: 'NO_RESULT' })
    }
  })
})

describe('T181 扫到非本应用二维码', () => {
  it('返回 PAYLOAD_INVALID，文案沿用 parsePairScan 的中文提示', async () => {
    const outcome = await scanPairCode(makePort({ scanQrCode: async () => ['https://example.com/pair?token=1'] }))
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('PAYLOAD_INVALID')
    expect(outcome.message).toBe('二维码不是 Allegro 配对码')
  })

  it('缺 token 的配对码同样拒绝', async () => {
    const outcome = await scanPairCode(makePort({ scanQrCode: async () => ['allegro-sync://10.0.0.8:9527?device=x'] }))
    expect(outcome).toMatchObject({ ok: false, reason: 'PAYLOAD_INVALID' })
  })
})

describe('T182 插件异常', () => {
  it('扫码抛错 → SCAN_FAILED 并带上原因', async () => {
    const outcome = await scanPairCode(makePort({ scanQrCode: async () => { throw new Error('camera busy') } }))
    expect(outcome.ok).toBe(false)
    if (outcome.ok) return
    expect(outcome.reason).toBe('SCAN_FAILED')
    expect(outcome.message).toContain('camera busy')
  })

  it('权限查询抛错 → SCAN_FAILED，不误报为权限被拒', async () => {
    const outcome = await scanPairCode(makePort({ ensurePermission: async () => { throw new Error('no activity') } }))
    expect(outcome).toMatchObject({ ok: false, reason: 'SCAN_FAILED' })
  })
})
