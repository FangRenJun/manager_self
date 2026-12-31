import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'

import type { Asset } from '../src/types'
import {
  PackContractError,
  PackVersionError,
  computeChecksum,
  countRecords,
  inspectAllegroPack,
  mapAssetToPackEntry,
  readAllegroPack,
  writeAllegroPack,
} from '../src/pack'

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    asset_id: 'a1',
    product_id: 'p1',
    file_path: '/local/a1.png',
    url: null,
    checksum: 'a'.repeat(64),
    size: 12,
    sort_order: 0,
    is_thumbnail: true,
    is_ai_generated: false,
    needs_ai_watermark: false,
    deleted_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

const PAYLOAD = {
  products: [
    { product_id: 'p1', name: 'Zabawka — ąęćłńóśźż', category_params: { material: ['drewno', 'plastik'] } },
  ],
  assets: [
    {
      asset_id: 'a1',
      product_id: 'p1',
      url: null,
      checksum: 'a'.repeat(64),
      size: 12,
      sort_order: 0,
      is_thumbnail: true,
      is_ai_generated: false,
      needs_ai_watermark: false,
    },
  ],
}

describe('T50 pack format', () => {
  it('counts records including assets', () => {
    expect(countRecords(PAYLOAD)).toBe(2)
    expect(countRecords({ products: [1, 2], assets: [1] })).toBe(3)
    expect(countRecords({ base_snapshots: [1, 2] })).toBe(0)
  })

  it('maps asset rows without file_path/deleted_at and skips deleted assets', () => {
    const entry = mapAssetToPackEntry(makeAsset())
    expect(entry).not.toBeNull()
    expect(entry && 'file_path' in entry).toBe(false)
    expect(entry && 'deleted_at' in entry).toBe(false)
    expect(mapAssetToPackEntry(makeAsset({ deleted_at: '2026-01-02T00:00:00.000Z' }))).toBeNull()
  })

  it('rejects payloads carrying change_logs', async () => {
    await expect(
      writeAllegroPack({
        payload: { ...PAYLOAD, change_logs: [] },
        export_type: 'full',
        base_last_seq: 0,
        includes_assets: false,
        device_id: 'dev-a',
        app_version: '0.1.0',
      }),
    ).rejects.toBeInstanceOf(PackContractError)
  })

  it('requires matching assets when includes_assets is true', async () => {
    const base = {
      payload: PAYLOAD,
      export_type: 'full' as const,
      base_last_seq: 0,
      includes_assets: true,
      device_id: 'dev-a',
      app_version: '0.1.0',
    }
    await expect(writeAllegroPack(base)).rejects.toBeInstanceOf(PackContractError)
    await expect(
      writeAllegroPack({ ...base, assets: [{ path: 'other.png', bytes: new Uint8Array([1]) }] }),
    ).rejects.toBeInstanceOf(PackContractError)
  })

  it('accepts an injected hash function', async () => {
    const hashFn = (bytes: Uint8Array): string => `fixed-${bytes.length}`
    const { bytes, manifest } = await writeAllegroPack({
      payload: PAYLOAD,
      export_type: 'full',
      base_last_seq: 0,
      includes_assets: true,
      device_id: 'dev-a',
      app_version: '0.1.0',
      assets: [{ path: 'a1.png', bytes: new Uint8Array([1, 2, 3]) }],
      hashFn,
    })
    expect(manifest.checksum.startsWith('fixed-')).toBe(true)
    expect((await readAllegroPack(bytes, { hashFn })).checksum_ok).toBe(true)
    expect((await readAllegroPack(bytes)).checksum_ok).toBe(false)
  })
})

describe('T51/T52/T53 pack round-trip, tamper, metadata-only', () => {
  const ASSETS = [{ path: 'a1.png', bytes: new Uint8Array([1, 2, 3]) }]

  it('round-trips payload with Polish characters, multi_enum and binary assets', async () => {
    const { bytes, manifest } = await writeAllegroPack({
      payload: PAYLOAD,
      export_type: 'full',
      base_last_seq: 12,
      includes_assets: true,
      device_id: 'dev-a',
      app_version: '0.1.0',
      assets: ASSETS,
    })
    expect(manifest.record_count).toBe(2)
    expect(manifest.includes_assets).toBe(true)

    const read = await readAllegroPack(bytes)
    expect(read.checksum_ok).toBe(true)
    expect(read.payload).toEqual(PAYLOAD)
    expect(JSON.stringify(read.payload)).toContain('ąęćłńóśźż')
  })

  it('detects payload tampering', async () => {
    const { bytes } = await writeAllegroPack({
      payload: PAYLOAD,
      export_type: 'full',
      base_last_seq: 0,
      includes_assets: true,
      device_id: 'dev-a',
      app_version: '0.1.0',
      assets: ASSETS,
    })
    const zip = await JSZip.loadAsync(bytes)
    zip.file('payload.json', '{"products":[]}')
    const tampered = await zip.generateAsync({ type: 'uint8array' })

    const read = await readAllegroPack(tampered)
    expect(read.checksum_ok).toBe(false)
  })

  it('keeps metadata only when includes_assets is false', async () => {
    const { bytes, manifest } = await writeAllegroPack({
      payload: PAYLOAD,
      export_type: 'changes',
      base_last_seq: 3,
      includes_assets: false,
      device_id: 'dev-a',
      app_version: '0.1.0',
      assets: ASSETS,
    })
    expect(manifest.includes_assets).toBe(false)
    const zip = await JSZip.loadAsync(bytes)
    expect(Object.keys(zip.files).some((path) => path.startsWith('assets/'))).toBe(false)
    expect((await readAllegroPack(bytes)).checksum_ok).toBe(true)
  })

  it('rejects unsupported pack versions', async () => {
    const zip = new JSZip()
    zip.file(
      'manifest.json',
      JSON.stringify({ format: 'allegro-pack', pack_version: 99, checksum: 'x' }),
    )
    zip.file('payload.json', '{}')
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    await expect(readAllegroPack(bytes)).rejects.toBeInstanceOf(PackVersionError)
    await expect(inspectAllegroPack(bytes)).rejects.toBeInstanceOf(PackVersionError)
  })
})

describe('T54/T80 logs and checksum format', () => {
  it('writes source=pack logs when importing (helper contract)', async () => {
    const { filterPushableLogs, buildEntityCreateLog } = await import('../src/merge')
    const log = buildEntityCreateLog({
      entity_type: 'product',
      entity_id: 'p9',
      sygnatura: 'A-9',
      device_id: 'dev-a',
      seq: 9,
      source: 'pack',
      changed_at: '2026-01-01T00:00:00.000Z',
    })
    expect(log.source).toBe('pack')
    expect(filterPushableLogs([log])).toHaveLength(1)
  })

  it('produces bare 64-char hex checksums', () => {
    const checksum = computeChecksum({
      data: new TextEncoder().encode('{"a":1}'),
      assets: [{ path: 'x.png', bytes: new Uint8Array([1]) }],
    })
    expect(checksum).toMatch(/^[0-9a-f]{64}$/)
    expect(checksum.startsWith('sha256:')).toBe(false)
  })
})
