/**
 * `@allegro/core/web`：给 WebView / Capacitor 移动端用的子入口。
 *
 * 与根入口的唯一差异是**不引用 `pack/checksum-node.ts`**（`node:crypto` 唯一落点），
 * 因此 sha256 必须由调用方注入（`setDefaultSha256(webSha256)` 或每次传 `hashFn`）。
 * `tests/webEntry.test.ts` 会静态遍历本文件的导入图，确认没有任何 `node:` 依赖。
 */
export * from './enums'
export * from './constants'
export * from './types'
export * from './schemas'
export * from './db'
export * from './validation'
export * from './merge'
export * from './sync'
export * from './labels'
export * from './csv'
export * from './pack/pack-format'
export * from './pack/pack-import-plan'
export * from './pack/checksum'
export { webSha256 } from './pack/checksum-web'
export { writeAllegroPack } from './pack/pack-writer'
export type { WritePackInput } from './pack/pack-writer'
export { readAllegroPack, inspectAllegroPack } from './pack/pack-reader'
export type { ReadPackResult } from './pack/pack-reader'
