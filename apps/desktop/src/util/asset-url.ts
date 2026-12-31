import type { Asset } from '@allegro/core'

/** 本地图走 `allegro-asset://`；URL-only 图直接使用外部地址。 */
export function assetSrc(asset: Pick<Asset, 'file_path' | 'url'>): string | null {
  if (asset.file_path) {
    const encoded = asset.file_path.split('/').map((segment) => encodeURIComponent(segment)).join('/')
    return `allegro-asset://local/${encoded}`
  }
  return asset.url ?? null
}
