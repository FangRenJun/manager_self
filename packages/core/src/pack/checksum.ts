import type { AllegroPackManifest } from '../types/pack.types'

export interface PackAssetBytes {
  path: string
  bytes: Uint8Array
}

/** 可注入的 sha256（裸 hex）；Node 实现见 `checksum-node.ts`，WebView 实现见 `checksum-web.ts`。 */
export type Sha256Fn = (bytes: Uint8Array) => string

const MISSING_SHA256_MESSAGE =
  '未注入 sha256 实现：Node 端从 `@allegro/core` 导入（自动注册 node:crypto），WebView 端从 `@allegro/core/web` 注入 `webSha256`'

let defaultSha256: Sha256Fn | null = null

/** 注册（或清除）全局默认 sha256；无 Node 环境必须显式注入，不静默回退。 */
export function setDefaultSha256(fn: Sha256Fn | null): void {
  defaultSha256 = fn
}

export function getDefaultSha256(): Sha256Fn | null {
  return defaultSha256
}

/** 优先用显式传入的 `hashFn`，其次全局默认；两者都没有直接抛错，避免打包后拿到 `undefined` 静默失败。 */
export function resolveSha256(hashFn?: Sha256Fn): Sha256Fn {
  const resolved = hashFn ?? defaultSha256
  if (!resolved) throw new Error(MISSING_SHA256_MESSAGE)
  return resolved
}

export function sha256Hex(bytes: Uint8Array | string, hashFn?: Sha256Fn): string {
  const input = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes
  return resolveSha256(hashFn)(input)
}

/** 键排序后的规范 JSON（用于 payload 与摘要输入的稳定性）。 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** 规范化 JSON 摘要 + `assets/` 按路径排序摘要，合并为 SHA-256（裸 hex）。 */
export function computeChecksum(input: {
  data: Uint8Array
  assets: PackAssetBytes[]
  hashFn?: Sha256Fn
}): string {
  const hash = resolveSha256(input.hashFn)
  const payloadDigest = hash(input.data)
  const assetDigests = [...input.assets]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((asset) => `${asset.path}:${hash(asset.bytes)}`)
  return hash(new TextEncoder().encode([payloadDigest, ...assetDigests].join('\n')))
}

export function verifyChecksum(manifest: AllegroPackManifest, computed: string): boolean {
  return manifest.checksum === computed
}
