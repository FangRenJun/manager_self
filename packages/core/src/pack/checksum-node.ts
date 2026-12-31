import { createHash } from 'node:crypto'

import { setDefaultSha256 } from './checksum'
import type { Sha256Fn } from './checksum'

/**
 * Node 内置 sha256（裸 hex）。本模块是 `packages/core` 里唯一允许 `import 'node:crypto'` 的文件，
 * 且被 `pack/index.ts` 引用 → 只要走根入口 `@allegro/core` 就自动注册为默认实现；
 * `@allegro/core/web` 子入口刻意不引用本文件，WebView 打包不会命中 `node:crypto`。
 */
export const nodeSha256: Sha256Fn = (bytes) => createHash('sha256').update(bytes).digest('hex')

setDefaultSha256(nodeSha256)
