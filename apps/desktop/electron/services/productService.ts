import type { DatabaseSync } from 'node:sqlite'

import { htmlExcerpt } from '@allegro/core/labels'

import { mapAssetRow, mapChangeLogRow, mapProductRow } from './types'
import type { ProductDetail, ProductListFilter, ProductListResult } from './types'

export function listProducts(db: DatabaseSync, filter: ProductListFilter = {}): ProductListResult {
  const where: string[] = []
  const params: Record<string, string | number> = {}

  if (!filter.includeDeleted) where.push('deleted_at IS NULL')
  if (filter.status) {
    where.push('product_status = :status')
    params.status = filter.status
  }
  if (filter.categoryId) {
    where.push('category_id = :categoryId')
    params.categoryId = filter.categoryId
  }
  if (filter.query && filter.query.trim().length > 0) {
    where.push('(sygnatura LIKE :query OR name LIKE :query OR brand LIKE :query)')
    params.query = `%${filter.query.trim()}%`
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
  const page = Math.max(1, filter.page ?? 1)
  const pageSize = Math.min(200, Math.max(1, filter.pageSize ?? 50))
  const offset = (page - 1) * pageSize

  const total = Number(
    (db.prepare(`SELECT COUNT(*) AS count FROM products ${whereSql}`).get(params) as { count: number }).count,
  )
  const rows = db
    .prepare(
      `SELECT product_id, sygnatura, name, brand, category_path, product_status, price_minor, stock, description, updated_at, deleted_at
       FROM products ${whereSql}
       ORDER BY updated_at DESC, sygnatura ASC
       LIMIT :limit OFFSET :offset`,
    )
    .all({ ...params, limit: pageSize, offset }) as Array<Record<string, unknown>>

  return {
    items: rows.map((row) => ({
      product_id: String(row.product_id),
      sygnatura: String(row.sygnatura),
      name: String(row.name),
      brand: String(row.brand),
      category_path: (row.category_path as string | null) ?? null,
      product_status: row.product_status as ProductListResult['items'][number]['product_status'],
      price: row.price_minor === null ? null : Number(row.price_minor) / 100,
      stock: Number(row.stock),
      description_excerpt: htmlExcerpt(row.description as string | null),
      updated_at: String(row.updated_at),
      deleted_at: (row.deleted_at as string | null) ?? null,
    })),
    total,
  }
}

export interface CategorySuggestion {
  category_id: string
  category_path: string | null
  product_count: number
}

/** 商品库里出现过的非空类目，用于模板 `match_rules.category_ids` 建议。 */
export function listProductCategories(db: DatabaseSync): CategorySuggestion[] {
  const rows = db
    .prepare(
      `SELECT category_id, MAX(category_path) AS category_path, COUNT(*) AS product_count
       FROM products
       WHERE deleted_at IS NULL AND category_id IS NOT NULL AND TRIM(category_id) <> ''
       GROUP BY category_id ORDER BY product_count DESC, category_id ASC`,
    )
    .all() as Array<Record<string, unknown>>
  return rows.map((row) => ({
    category_id: String(row.category_id),
    category_path: (row.category_path as string | null) ?? null,
    product_count: Number(row.product_count),
  }))
}

export function getProductDetail(db: DatabaseSync, productId: string): ProductDetail | null {
  if (!productId) return null
  const row = db.prepare('SELECT * FROM products WHERE product_id = ?').get(productId) as
    | Record<string, unknown>
    | undefined
  if (!row) return null

  const assetRows = db
    .prepare('SELECT * FROM assets WHERE product_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC')
    .all(productId) as Array<Record<string, unknown>>
  const logRows = db
    .prepare('SELECT * FROM change_logs WHERE entity_type = ? AND entity_id = ? ORDER BY seq DESC LIMIT 20')
    .all('product', productId) as Array<Record<string, unknown>>

  return {
    product: mapProductRow(row),
    assets: assetRows.map(mapAssetRow),
    changeLogs: logRows.map(mapChangeLogRow),
  }
}
