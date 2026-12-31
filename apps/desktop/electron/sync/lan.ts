import { networkInterfaces } from 'node:os'

import QRCode from 'qrcode'

/** 取第一个非内网回环的 IPv4；取不到时退回 `127.0.0.1`。 */
export function getLanIp(): string {
  const interfaces = networkInterfaces()
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries ?? []) {
      if (entry.family === 'IPv4' && !entry.internal && !entry.address.startsWith('169.254.')) {
        return entry.address
      }
    }
  }
  return '127.0.0.1'
}

export function buildPairUrl(input: { ip: string; port: number; token: string; deviceId: string }): string {
  return `allegro-sync://${input.ip}:${input.port}?token=${encodeURIComponent(input.token)}&device=${encodeURIComponent(input.deviceId)}`
}

export async function pairQrDataUrl(url: string): Promise<string> {
  if (url.length === 0) return ''
  return QRCode.toDataURL(url, { margin: 1, width: 240, errorCorrectionLevel: 'M' })
}
