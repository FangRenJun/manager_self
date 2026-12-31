import { describe, expect, it } from 'vitest'

import type { Asset } from '../src/types'
import { validateAssets } from '../src/validation'

const NOW = '2026-01-01T00:00:00.000Z'

function makeAsset(index: number, overrides: Partial<Asset> = {}): Asset {
  return {
    asset_id: `asset-${index}`,
    product_id: '01HX0000000000000000000001',
    file_path: null,
    url: `https://example.com/${index}.png`,
    checksum: null,
    size: null,
    sort_order: index,
    is_thumbnail: index === 0,
    is_ai_generated: false,
    needs_ai_watermark: false,
    deleted_at: null,
    created_at: NOW,
    ...overrides,
  }
}

function codes(result: { issues: Array<{ code: string }> }): string[] {
  return result.issues.map((issue) => issue.code)
}

describe('T37 asset validation', () => {
  it('accepts 15/16 images with exactly one thumbnail', () => {
    expect(validateAssets(Array.from({ length: 15 }, (_, i) => makeAsset(i))).ok).toBe(true)
    expect(validateAssets(Array.from({ length: 16 }, (_, i) => makeAsset(i))).ok).toBe(true)
  })

  it('rejects 17 active images', () => {
    const assets = Array.from({ length: 17 }, (_, i) => makeAsset(i))
    expect(codes(validateAssets(assets))).toContain('ASSET_LIMIT_EXCEEDED')
  })

  it('ignores deleted assets for limit and thumbnail rules', () => {
    const assets = Array.from({ length: 16 }, (_, i) => makeAsset(i))
    assets.push(makeAsset(99, { deleted_at: NOW, is_thumbnail: true, sort_order: 99 }))
    expect(validateAssets(assets).ok).toBe(true)
  })

  it('rejects zero or multiple thumbnails', () => {
    expect(codes(validateAssets([makeAsset(0, { is_thumbnail: false })]))).toContain(
      'ASSET_THUMBNAIL_COUNT_INVALID',
    )
    expect(
      codes(validateAssets([makeAsset(0), makeAsset(1, { is_thumbnail: true, sort_order: 1 })])),
    ).toContain('ASSET_THUMBNAIL_COUNT_INVALID')
  })

  it('rejects duplicate sort_order and missing source', () => {
    const assets = [makeAsset(0), makeAsset(1, { sort_order: 0 })]
    expect(codes(validateAssets(assets))).toContain('ASSET_ORDER_DUPLICATE')

    const noSource = [makeAsset(0, { url: null, file_path: '  ' })]
    expect(codes(validateAssets(noSource))).toContain('ASSET_SOURCE_MISSING')
  })
})
