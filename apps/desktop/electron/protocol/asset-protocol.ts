import { net, protocol } from 'electron'

import { resolveAssetPath } from './asset-path'

export const ASSET_SCHEME = 'allegro-asset'

/** 必须在 `app.whenReady()` 之前调用。 */
export function registerAssetScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSET_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
    },
  ])
}

/** 在 ready 之后注册：仅放行 `assetsDir` 下的文件，拒绝穿越与绝对路径。 */
export function handleAssetProtocol(userDataDir: string, assetsDir: string): void {
  protocol.handle(ASSET_SCHEME, async (request) => {
    let pathname = ''
    try {
      pathname = new URL(request.url).pathname
    } catch {
      return new Response('bad request', { status: 400 })
    }
    const target = resolveAssetPath(userDataDir, assetsDir, pathname)
    if (!target) return new Response('forbidden', { status: 403 })
    return net.fetch(`file://${target.replace(/\\/g, '/')}`)
  })
}
