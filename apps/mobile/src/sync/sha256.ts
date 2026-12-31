import { setDefaultSha256, webSha256 } from '@allegro/core/web'

/**
 * 移动端注入纯 JS sha256：`@allegro/core/web` 刻意不含 `node:crypto`，
 * 因此必须在应用启动（以及每个用到 checksum 的测试）时显式注入，缺省会抛错而不是静默降级。
 */
export function installWebSha256(): void {
  setDefaultSha256(webSha256)
}

export { webSha256 }
