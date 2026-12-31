import { readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'

import type { DatabaseSync } from 'node:sqlite'

import { mapAssetsToPackEntries, writeAllegroPack } from '@allegro/core'
import type { Asset, PackAssetBytes } from '@allegro/core'

import { loadDefsByCategory } from '../db/validation-context'
import { evaluateExport } from './csvExportService'
import { ServiceError } from './errors'
import { listProfiles } from './profileService'
import { listSafetyInfoTemplates } from './safetyInfoService'
import { listTemplates } from './templateService'
import { mapAssetRow } from './types'

export interface PackExportInput {
  productIds: string[]
  filePath: string
  includesAssets: boolean
}

export interface PackExportContext {
  /** 资产 `file_path` 相对该目录（`assets/<productId>/<assetId>.<ext>`）。 */
  userDataDir: string
  appVersion: string
  deviceId: string
}

export interface PackExportResult {
  job_id: string
  file_path: string
  file_name: string
  size: number
  sha256: string
  record_count: number
  asset_count: number
  /** 因只有 URL、无本地文件而跳过打包的图片数（两种模式口径一致）。 */
  skipped_url_assets: number
  includes_assets: boolean
  export_type: 'full'
}

function newJobId(): string {
  return `job_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** `allegro_pack_YYYYMMDD_HHmm.allegro-pack`（本地时间）。 */
export function packFileName(date: Date = new Date()): string {
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}`
  return `allegro_pack_${day}_${time}.allegro-pack`
}

/** 离线包资产只收 `file_path` 非空的未删除资产；纯 URL 资产不进包。 */
function listProductAssets(db: DatabaseSync, productIds: string[]): Asset[] {
  const placeholders = productIds.map(() => '?').join(', ')
  const rows = db
    .prepare(
      `SELECT * FROM assets
       WHERE deleted_at IS NULL AND file_path IS NOT NULL AND product_id IN (${placeholders})
       ORDER BY product_id, sort_order`,
    )
    .all(...productIds) as Array<Record<string, unknown>>
  return rows.map(mapAssetRow)
}

function countUrlOnlyAssets(db: DatabaseSync, productIds: string[]): number {
  const placeholders = productIds.map(() => '?').join(', ')
  const row = db
    .prepare(
      `SELECT COUNT(*) AS count FROM assets
       WHERE deleted_at IS NULL AND file_path IS NULL AND product_id IN (${placeholders})`,
    )
    .get(...productIds) as { count: number }
  return Number(row.count)
}

function readAssetBytes(assets: Asset[], userDataDir: string): PackAssetBytes[] {
  const bytes: PackAssetBytes[] = []
  for (const asset of assets) {
    if (!asset.file_path) continue
    const absolute = join(userDataDir, asset.file_path)
    try {
      bytes.push({
        path: `${asset.asset_id}${extname(asset.file_path)}`,
        bytes: new Uint8Array(readFileSync(absolute)),
      })
    } catch {
      throw new ServiceError('ASSET_SOURCE_MISSING', `资产文件不存在：${asset.file_path}`)
    }
  }
  return bytes
}

function writeExportJob(
  db: DatabaseSync,
  input: {
    jobId: string
    filePath: string
    selectedCount: number
    warningsCount: number
    snapshot: Record<string, unknown>
    createdAt: string
    status: 'succeeded' | 'failed'
    errorMessage: string | null
  },
): void {
  db.prepare(
    `INSERT INTO export_jobs
      (job_id, file_name, file_path, template_id, template_version, selected_count, warnings_count,
       status, error_message, validation_snapshot, created_at, finished_at)
     VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.jobId,
    basename(input.filePath),
    input.status === 'succeeded' ? input.filePath : '',
    input.selectedCount,
    input.warningsCount,
    input.status,
    input.errorMessage,
    JSON.stringify(input.snapshot),
    input.createdAt,
    new Date().toISOString(),
  )
}

/**
 * Phase 4 只做 `export_type='full'`（`base_last_seq=0`）；`changes` 语义留到 Phase 5。
 * 商品范围与 CSV 导出一致：未删除且通过 `validateForExport` 的商品；pack 不改商品状态。
 */
export async function exportPack(
  db: DatabaseSync,
  input: PackExportInput,
  ctx: PackExportContext,
): Promise<PackExportResult> {
  const targetPath = String(input.filePath ?? '').trim()
  if (targetPath.length === 0) throw new ServiceError('INPUT_INVALID', '请先选择保存位置')

  const evaluation = evaluateExport(db, input.productIds)
  if (evaluation.blocked.length > 0) {
    throw new ServiceError('EXPORT_VALIDATION_FAILED', '导出校验未通过，存在阻断项', evaluation.issues)
  }

  const jobId = newJobId()
  const createdAt = new Date().toISOString()
  const productIds = evaluation.passed.map((product) => product.product_id)
  const assets = listProductAssets(db, productIds)
  const assetEntries = mapAssetsToPackEntries(assets)
  const skippedUrlAssets = countUrlOnlyAssets(db, productIds)
  const includesAssets = Boolean(input.includesAssets)
  const snapshotBase = {
    export_kind: 'pack',
    export_type: 'full',
    includes_assets: includesAssets,
    selected_count: evaluation.products.length,
    product_ids: productIds,
    warnings_count: evaluation.warnings_count,
    warnings: evaluation.warnings,
    skipped_url_assets: skippedUrlAssets,
  }

  try {
    const payload: Record<string, unknown> = {
      products: evaluation.passed,
      assets: assetEntries,
      manufacturer_profiles: listProfiles(db, 'manufacturer'),
      responsible_person_profiles: listProfiles(db, 'responsible'),
      safety_info_templates: listSafetyInfoTemplates(db),
      product_templates: listTemplates(db),
      category_param_defs: Object.values(loadDefsByCategory(db)).flat(),
    }

    const { bytes, manifest } = await writeAllegroPack({
      payload,
      export_type: 'full',
      base_last_seq: 0,
      includes_assets: includesAssets,
      device_id: ctx.deviceId,
      app_version: ctx.appVersion,
      ...(includesAssets ? { assets: readAssetBytes(assets, ctx.userDataDir) } : {}),
    })

    writeFileSync(targetPath, Buffer.from(bytes))
    const size = statSync(targetPath).size

    writeExportJob(db, {
      jobId,
      filePath: targetPath,
      selectedCount: evaluation.products.length,
      warningsCount: evaluation.warnings_count,
      snapshot: {
        ...snapshotBase,
        record_count: manifest.record_count,
        asset_count: assetEntries.length,
        sha256: manifest.checksum,
        file_size: size,
      },
      createdAt,
      status: 'succeeded',
      errorMessage: null,
    })

    return {
      job_id: jobId,
      file_path: targetPath,
      file_name: basename(targetPath),
      size,
      sha256: manifest.checksum,
      record_count: manifest.record_count,
      asset_count: assetEntries.length,
      includes_assets: includesAssets,
      skipped_url_assets: skippedUrlAssets,
      export_type: 'full',
    }
  } catch (error) {
    writeExportJob(db, {
      jobId,
      filePath: targetPath,
      selectedCount: evaluation.products.length,
      warningsCount: evaluation.warnings_count,
      snapshot: snapshotBase,
      createdAt,
      status: 'failed',
      errorMessage: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}
