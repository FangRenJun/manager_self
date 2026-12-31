import { MAX_ASSETS_PER_PRODUCT } from '../constants'
import type { Asset, ValidationIssue, ValidationResult } from '../types'
import { makeIssue, toResult } from './issue'

/** 只统计未软删除的资产；16 张上限、缩略图唯一、排序唯一、来源非空。 */
export function validateAssets(assets: Asset[]): ValidationResult {
  const active = assets.filter((asset) => asset.deleted_at === null)
  const issues: ValidationIssue[] = []

  if (active.length > MAX_ASSETS_PER_PRODUCT) {
    issues.push(
      makeIssue('ASSET_LIMIT_EXCEEDED', `图片最多 ${MAX_ASSETS_PER_PRODUCT} 张，当前 ${active.length} 张`, {
        field: 'assets',
      }),
    )
  }

  const thumbnails = active.filter((asset) => asset.is_thumbnail)
  if (thumbnails.length !== 1) {
    issues.push(
      makeIssue('ASSET_THUMBNAIL_COUNT_INVALID', `必须且仅有一张缩略图，当前 ${thumbnails.length} 张`, {
        field: 'assets',
      }),
    )
  }

  const seenOrders = new Set<number>()
  for (const asset of active) {
    if (seenOrders.has(asset.sort_order)) {
      issues.push(
        makeIssue('ASSET_ORDER_DUPLICATE', `sort_order ${asset.sort_order} 重复`, {
          field: 'assets',
          context: { asset_id: asset.asset_id },
        }),
      )
    }
    seenOrders.add(asset.sort_order)

    const hasPath = Boolean(asset.file_path?.trim())
    const hasUrl = Boolean(asset.url?.trim())
    if (!hasPath && !hasUrl) {
      issues.push(
        makeIssue('ASSET_SOURCE_MISSING', 'file_path 与 url 至少一个非空', {
          field: 'assets',
          context: { asset_id: asset.asset_id },
        }),
      )
    }
  }

  return toResult(issues)
}
