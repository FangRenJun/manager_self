// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import { assetSrc } from '../src/util/asset-url'

describe('assetSrc', () => {
  it('本地图走 allegro-asset 协议并编码路径', () => {
    expect(assetSrc({ file_path: 'assets/p 1/a.png', url: null })).toBe(
      'allegro-asset://local/assets/p%201/a.png',
    )
  })

  it('URL-only 图直接返回外部地址', () => {
    expect(assetSrc({ file_path: null, url: 'https://example.com/a.png' })).toBe('https://example.com/a.png')
  })

  it('无图源返回 null', () => {
    expect(assetSrc({ file_path: null, url: null })).toBeNull()
  })
})
