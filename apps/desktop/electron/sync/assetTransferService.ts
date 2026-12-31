import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

import { MAX_ASSET_BYTES } from '@allegro/core'

import { ServiceError } from '../services/errors'
import { readSetting, writeSetting } from '../services/settingsService'
import type { SyncManifestAsset } from './manifestService'
import { mapAssetRowToManifest } from './manifestService'
import type { SyncPeerEndpoint } from './client'
import { downloadAsset } from './client'

export type SyncAssetMode = 'metadata' | 'on_demand' | 'full'

export const SYNC_ASSET_MODE_KEY = 'sync.asset_mode'
/** 与本地添加上限同源：core `MAX_ASSET_BYTES`（20MB）。 */
export const SYNC_MAX_ASSET_BYTES = MAX_ASSET_BYTES
export const DEFAULT_ASSET_MODE: SyncAssetMode = 'on_demand'

const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

export function readAssetMode(db: DatabaseSync): SyncAssetMode {
  const stored = readSetting<string>(db, SYNC_ASSET_MODE_KEY)
  return stored === 'metadata' || stored === 'full' || stored === 'on_demand' ? stored : DEFAULT_ASSET_MODE
}

export function writeAssetMode(db: DatabaseSync, mode: SyncAssetMode): SyncAssetMode {
  writeSetting(db, SYNC_ASSET_MODE_KEY, mode)
  return mode
}

export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function isChecksumHex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function assetRow(db: DatabaseSync, assetId: string): Record<string, unknown> | null {
  const row = db.prepare('SELECT * FROM assets WHERE asset_id = ?').get(assetId) as
    | Record<string, unknown>
    | undefined
  return row ?? null
}

function absolutePathOf(userDataDir: string, filePath: string): string {
  return resolve(userDataDir, filePath)
}

/** 读取本地图片；`file_path` 为空或文件缺失一律 `ASSET_NOT_FOUND`。 */
export function readAssetBytes(
  db: DatabaseSync,
  userDataDir: string,
  assetId: string,
): { bytes: Uint8Array; checksum: string } {
  const row = assetRow(db, assetId)
  const filePath = row?.file_path as string | null | undefined
  if (!row || !filePath) throw new ServiceError('ASSET_NOT_FOUND', `资产没有本地文件：${assetId}`)
  const absolute = absolutePathOf(userDataDir, filePath)
  if (!existsSync(absolute)) throw new ServiceError('ASSET_NOT_FOUND', `资产文件不存在：${assetId}`)

  const bytes = readFileSync(absolute)
  return { bytes, checksum: sha256Of(bytes) }
}

function extensionFor(
  existingPath: string | null | undefined,
  contentType: string | undefined,
  bytes: Uint8Array,
): string {
  const existing = existingPath ? extname(existingPath).replace(/^\./, '').toLowerCase() : ''
  if (existing.length > 0) return existing
  if (contentType && CONTENT_TYPE_EXTENSIONS[contentType]) return CONTENT_TYPE_EXTENSIONS[contentType]
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) return 'png'
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpg'
  if (bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp'
  return 'bin'
}

function safeSegment(value: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(value)
}

export interface StoreAssetResult {
  asset_id: string
  stored: boolean
  skipped: boolean
  checksum: string
  file_path: string | null
}

/**
 * 落盘接收到的图片：校验 20MB 上限与 `x-checksum`，同 checksum 已存在则跳过。
 * 失败时抛 `PAYLOAD_TOO_LARGE` / `CHECKSUM_MISMATCH` / `ENTITY_NOT_FOUND`。
 */
export function storeIncomingAsset(
  db: DatabaseSync,
  input: {
    userDataDir: string
    assetId: string
    bytes: Uint8Array
    expectedChecksum: string
    contentType?: string
    manifest?: SyncManifestAsset
    now?: string
  },
): StoreAssetResult {
  if (input.bytes.length > SYNC_MAX_ASSET_BYTES) {
    throw new ServiceError('PAYLOAD_TOO_LARGE', `图片超过 ${SYNC_MAX_ASSET_BYTES / 1024 / 1024}MB 上限`)
  }
  if (!isChecksumHex(input.expectedChecksum)) {
    throw new ServiceError('CHECKSUM_MISMATCH', 'x-checksum 必须为 64 位裸 sha256 hex')
  }
  const checksum = sha256Of(input.bytes)
  if (checksum !== input.expectedChecksum) {
    throw new ServiceError('CHECKSUM_MISMATCH', '图片 checksum 与请求头不一致，未写入')
  }

  const now = input.now ?? new Date().toISOString()
  const current = assetRow(db, input.assetId)
  const currentPath = (current?.file_path as string | null | undefined) ?? null
  if (currentPath) {
    const absolute = absolutePathOf(input.userDataDir, currentPath)
    if (existsSync(absolute) && sha256Of(readFileSync(absolute)) === checksum) {
      if (String(current?.checksum ?? '') !== checksum || Number(current?.size ?? -1) !== input.bytes.length) {
        db.prepare('UPDATE assets SET checksum = ?, size = ? WHERE asset_id = ?').run(
          checksum,
          input.bytes.length,
          input.assetId,
        )
      }
      return { asset_id: input.assetId, stored: false, skipped: true, checksum, file_path: currentPath }
    }
  }

  const productId = String(current?.product_id ?? input.manifest?.product_id ?? '')
  if (!current && !input.manifest) {
    throw new ServiceError('ENTITY_NOT_FOUND', `资产不存在：${input.assetId}`)
  }
  if (!safeSegment(productId) || !safeSegment(input.assetId)) {
    throw new ServiceError('INPUT_INVALID', '非法的商品或资产 ID')
  }

  const assetsDir = resolve(input.userDataDir, 'assets')
  const targetDir = resolve(assetsDir, productId)
  if (!targetDir.startsWith(assetsDir + sep)) throw new ServiceError('INPUT_INVALID', '非法资产目录')
  mkdirSync(targetDir, { recursive: true })

  const ext = extensionFor(currentPath, input.contentType, input.bytes)
  const absolute = join(targetDir, `${input.assetId}.${ext}`)
  writeFileSync(absolute, input.bytes)
  const relativePath = join('assets', productId, `${input.assetId}.${ext}`).split(sep).join('/')

  if (current) {
    db.prepare('UPDATE assets SET file_path = ?, checksum = ?, size = ? WHERE asset_id = ?').run(
      relativePath,
      checksum,
      input.bytes.length,
      input.assetId,
    )
  } else {
    const meta = input.manifest as SyncManifestAsset
    const thumbTaken = db
      .prepare('SELECT 1 AS hit FROM assets WHERE product_id = ? AND is_thumbnail = 1 AND deleted_at IS NULL')
      .get(productId)
    db.prepare(
      `INSERT INTO assets
        (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail,
         is_ai_generated, needs_ai_watermark, deleted_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      input.assetId,
      productId,
      relativePath,
      meta.url ?? null,
      checksum,
      input.bytes.length,
      meta.sort_order,
      meta.is_thumbnail && !thumbTaken ? 1 : 0,
      meta.is_ai_generated ? 1 : 0,
      meta.needs_ai_watermark ? 1 : 0,
      meta.deleted_at ?? null,
      now,
    )
  }

  return { asset_id: input.assetId, stored: true, skipped: false, checksum, file_path: relativePath }
}

export interface AssetTransferPlan {
  selected: SyncManifestAsset[]
  skippedUrlOnly: number
  skippedMode: number
  skippedDeleted: number
}

/** 纯 URL（`checksum` 为空）与已删除资产不参与传输；`metadata` 模式一个都不传。 */
export function planAssetTransfers(input: {
  assets: SyncManifestAsset[]
  mode: SyncAssetMode
  requestedAssetIds?: string[]
}): AssetTransferPlan {
  const requested = new Set(input.requestedAssetIds ?? [])
  const plan: AssetTransferPlan = { selected: [], skippedUrlOnly: 0, skippedMode: 0, skippedDeleted: 0 }
  for (const asset of input.assets) {
    if (asset.deleted_at !== null) {
      plan.skippedDeleted += 1
      continue
    }
    if (asset.checksum === null) {
      plan.skippedUrlOnly += 1
      continue
    }
    if (input.mode === 'metadata') {
      plan.skippedMode += 1
      continue
    }
    if (input.mode === 'on_demand' && !asset.is_thumbnail && !requested.has(asset.asset_id)) {
      plan.skippedMode += 1
      continue
    }
    plan.selected.push(asset)
  }
  return plan
}

function localAssetHasBytes(db: DatabaseSync, userDataDir: string, asset: SyncManifestAsset): boolean {
  const row = assetRow(db, asset.asset_id)
  const filePath = row?.file_path as string | null | undefined
  if (!filePath || !asset.checksum) return false
  const absolute = absolutePathOf(userDataDir, filePath)
  if (!existsSync(absolute)) return false
  return sha256Of(readFileSync(absolute)) === asset.checksum
}

export interface AssetTransferResult {
  downloaded: number
  skipped_existing: number
  skipped_url_only: number
  skipped_mode: number
  skipped_deleted: number
  failed: Array<{ asset_id: string; code: string; message: string }>
}

/** 按 `asset_mode` 从对端拉取图片；单个失败只记录，不回滚已完成的合并。 */
export async function transferAssets(
  db: DatabaseSync,
  input: {
    userDataDir: string
    peer: SyncPeerEndpoint
    assets: SyncManifestAsset[]
    mode?: SyncAssetMode
    requestedAssetIds?: string[]
    now?: string
  },
): Promise<AssetTransferResult> {
  const mode = input.mode ?? readAssetMode(db)
  const plan = planAssetTransfers({ assets: input.assets, mode, requestedAssetIds: input.requestedAssetIds })
  const result: AssetTransferResult = {
    downloaded: 0,
    skipped_existing: 0,
    skipped_url_only: plan.skippedUrlOnly,
    skipped_mode: plan.skippedMode,
    skipped_deleted: plan.skippedDeleted,
    failed: [],
  }

  for (const asset of plan.selected) {
    if (localAssetHasBytes(db, input.userDataDir, asset)) {
      result.skipped_existing += 1
      continue
    }
    try {
      const { bytes, checksum } = await downloadAsset(input.peer, asset.asset_id, asset.checksum ?? undefined)
      storeIncomingAsset(db, {
        userDataDir: input.userDataDir,
        assetId: asset.asset_id,
        bytes,
        expectedChecksum: checksum || (asset.checksum as string),
        manifest: asset,
        now: input.now,
      })
      result.downloaded += 1
    } catch (error) {
      result.failed.push({
        asset_id: asset.asset_id,
        code: error instanceof Error && 'code' in error ? String((error as { code: unknown }).code) : 'ASSET_TRANSFER_FAILED',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return result
}

/** 按需拉取单张原图（`on_demand` 模式下点击占位图触发）。 */
export async function fetchAssetById(
  db: DatabaseSync,
  input: { userDataDir: string; peer: SyncPeerEndpoint; assetId: string; now?: string },
): Promise<StoreAssetResult> {
  const row = assetRow(db, input.assetId)
  if (!row) throw new ServiceError('ENTITY_NOT_FOUND', `资产不存在：${input.assetId}`)
  const manifest = mapAssetRowToManifest(row)
  const { bytes, checksum } = await downloadAsset(input.peer, input.assetId, manifest.checksum ?? undefined)
  return storeIncomingAsset(db, {
    userDataDir: input.userDataDir,
    assetId: input.assetId,
    bytes,
    expectedChecksum: checksum || (manifest.checksum as string),
    manifest,
    now: input.now,
  })
}

export function assetFileSize(db: DatabaseSync, userDataDir: string, assetId: string): number | null {
  const row = assetRow(db, assetId)
  const filePath = row?.file_path as string | null | undefined
  if (!filePath) return null
  const absolute = absolutePathOf(userDataDir, filePath)
  return existsSync(absolute) ? statSync(absolute).size : null
}
