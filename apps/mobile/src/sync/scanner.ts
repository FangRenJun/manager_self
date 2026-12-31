import { PairInputError, parsePairScan } from './pairing'
import type { PairScanPayload } from './pairing'

/**
 * 扫码失败原因。UI 据此决定是提示重试还是降级到「粘贴二维码内容 / 手输 IP:端口 + 配对码」。
 * `NOT_NATIVE` 与 `UNSUPPORTED` 属环境不支持，配对页应直接隐藏扫码入口。
 */
export type ScanFailureReason =
  | 'NOT_NATIVE'
  | 'UNSUPPORTED'
  | 'PERMISSION_DENIED'
  | 'NO_RESULT'
  | 'PAYLOAD_INVALID'
  | 'SCAN_FAILED'

export interface ScanFailure {
  ok: false
  reason: ScanFailureReason
  message: string
}

export interface ScanSuccess {
  ok: true
  raw: string
  payload: PairScanPayload
}

export type ScanOutcome = ScanSuccess | ScanFailure

export interface ScannerProbe {
  available: boolean
  reason?: ScanFailureReason
  message?: string
}

export const SCAN_FAILURE_MESSAGES: Record<ScanFailureReason, string> = {
  NOT_NATIVE: '当前运行环境不支持扫码，请改用手动配对',
  UNSUPPORTED: '设备不支持扫码，请改用手动配对',
  PERMISSION_DENIED: '相机权限未开启，请在系统设置中允许后重试',
  NO_RESULT: '未识别到二维码，请重试或改用手动配对',
  PAYLOAD_INVALID: '二维码不是 Allegro 配对码',
  SCAN_FAILED: '扫码失败，请重试或改用手动配对',
}

/**
 * 插件适配端口。本模块不静态依赖 Capacitor 与扫码插件，
 * 生产用 `pluginScannerPort`（惰性 `import()`），测试注入假实现。
 */
export interface ScannerPort {
  isNativePlatform(): Promise<boolean>
  isSupported(): Promise<boolean>
  ensurePermission(): Promise<'granted' | 'denied'>
  scanQrCode(): Promise<string[]>
}

function failure(reason: ScanFailureReason, message?: string): ScanFailure {
  return { ok: false, reason, message: message ?? SCAN_FAILURE_MESSAGES[reason] }
}

function failureFromCause(reason: ScanFailureReason, cause: unknown): ScanFailure {
  const detail = cause instanceof Error ? cause.message : ''
  return failure(reason, detail ? `${SCAN_FAILURE_MESSAGES[reason]}：${detail}` : SCAN_FAILURE_MESSAGES[reason])
}

/** 探测扫码入口是否可用；不可用时给出原因，配对页据此隐藏「扫一扫」。 */
export async function probeScanner(port: ScannerPort): Promise<ScannerProbe> {
  try {
    if (!(await port.isNativePlatform())) {
      return { available: false, reason: 'NOT_NATIVE', message: SCAN_FAILURE_MESSAGES.NOT_NATIVE }
    }
    if (!(await port.isSupported())) {
      return { available: false, reason: 'UNSUPPORTED', message: SCAN_FAILURE_MESSAGES.UNSUPPORTED }
    }
  } catch (cause) {
    return { available: false, reason: 'UNSUPPORTED', message: failureFromCause('UNSUPPORTED', cause).message }
  }
  return { available: true }
}

/**
 * 扫一张配对二维码并解析成 `PairScanPayload`，复用 `parsePairScan`，
 * 因此扫码与粘贴走完全相同的校验与配对链路。
 */
export async function scanPairCode(port: ScannerPort): Promise<ScanOutcome> {
  const probe = await probeScanner(port)
  if (!probe.available) {
    return failure(probe.reason ?? 'UNSUPPORTED', probe.message)
  }

  let permission: 'granted' | 'denied'
  try {
    permission = await port.ensurePermission()
  } catch (cause) {
    return failureFromCause('SCAN_FAILED', cause)
  }
  if (permission !== 'granted') return failure('PERMISSION_DENIED')

  let rawValues: string[]
  try {
    rawValues = await port.scanQrCode()
  } catch (cause) {
    return failureFromCause('SCAN_FAILED', cause)
  }

  const raw = rawValues.map((value) => value.trim()).find((value) => value.length > 0)
  if (!raw) return failure('NO_RESULT')

  try {
    return { ok: true, raw, payload: parsePairScan(raw) }
  } catch (cause) {
    if (cause instanceof PairInputError) return failure('PAYLOAD_INVALID', cause.message)
    return failureFromCause('SCAN_FAILED', cause)
  }
}

/** 生产端口：`@capacitor-mlkit/barcode-scanning` 的原生 `scan()`，仅在原生平台被调用。 */
export const pluginScannerPort: ScannerPort = {
  async isNativePlatform() {
    const { Capacitor } = await import('@capacitor/core')
    return Capacitor.isNativePlatform()
  },
  async isSupported() {
    const { BarcodeScanner } = await import('@capacitor-mlkit/barcode-scanning')
    const { supported } = await BarcodeScanner.isSupported()
    return supported
  },
  async ensurePermission() {
    const { BarcodeScanner } = await import('@capacitor-mlkit/barcode-scanning')
    const checked = await BarcodeScanner.checkPermissions()
    if (checked.camera === 'granted') return 'granted'
    const requested = await BarcodeScanner.requestPermissions()
    return requested.camera === 'granted' ? 'granted' : 'denied'
  },
  async scanQrCode() {
    const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning')
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] })
    return barcodes.map((barcode) => barcode.rawValue ?? '')
  },
}
