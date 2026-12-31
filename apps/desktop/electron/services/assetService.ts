import type { DatabaseSync } from 'node:sqlite'

import type { Asset } from '@allegro/core'

import { mapAssetRow } from './types'

export function listAssets(db: DatabaseSync, productId: string): Asset[] {
  const rows = db
    .prepare('SELECT * FROM assets WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC')
    .all(productId) as Array<Record<string, unknown>>
  return rows.map(mapAssetRow)
}
