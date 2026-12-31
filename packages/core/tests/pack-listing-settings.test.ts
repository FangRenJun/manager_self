import { describe, expect, it } from 'vitest'

import { readAllegroPack, writeAllegroPack } from '../src/pack'

describe('A3 离线包携带 listing_settings', () => {
  it('payload 往返保留上架设置且 checksum 通过', async () => {
    const payload = {
      products: [
        {
          product_id: 'p1',
          sygnatura: 'A-000001',
          name: 'Zabawka',
          listing_settings: {
            delivery_method: 'courier',
            ship_from_country: 'PL',
            shipping_rates: [
              { id: '01HX0000000000000000000001', name: 'Kurier', price: 12.99 },
            ],
          },
        },
      ],
      assets: [],
      templates: [],
    }

    const { bytes, manifest } = await writeAllegroPack({
      payload,
      export_type: 'full',
      base_last_seq: 0,
      includes_assets: false,
      device_id: 'desktop',
      app_version: '0.1.0',
      created_at: '2026-01-01T00:00:00.000Z',
    })

    expect(manifest.record_count).toBeGreaterThan(0)
    const read = await readAllegroPack(bytes)
    expect(read.checksum_ok).toBe(true)
    expect(read.payload).toEqual(payload)
    expect((read.payload.products as Array<{ listing_settings: unknown }>)[0]!.listing_settings).toMatchObject({
      delivery_method: 'courier',
    })
  })
})
