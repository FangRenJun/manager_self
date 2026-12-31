import type { Asset } from '../types/product.types'
import type { AllegroPackManifest, PackAssetEntry } from '../types/pack.types'
import { PACK_VERSION } from '../constants'

export class PackVersionError extends Error {}

export class PackContractError extends Error {}

/** 资产行 → pack 元数据；不含 `file_path`、`deleted_at`；已删除资产不进入 pack。 */
export function mapAssetToPackEntry(asset: Asset): PackAssetEntry | null {
  if (asset.deleted_at !== null) return null
  return {
    asset_id: asset.asset_id,
    product_id: asset.product_id,
    url: asset.url,
    checksum: asset.checksum,
    size: asset.size,
    sort_order: asset.sort_order,
    is_thumbnail: asset.is_thumbnail,
    is_ai_generated: asset.is_ai_generated,
    needs_ai_watermark: asset.needs_ai_watermark,
  }
}

export function mapAssetsToPackEntries(assets: Asset[]): PackAssetEntry[] {
  return assets
    .map((asset) => mapAssetToPackEntry(asset))
    .filter((entry): entry is PackAssetEntry => entry !== null)
}

const COUNTED_KEYS = [
  'products',
  'assets',
  'manufacturer_profiles',
  'responsible_person_profiles',
  'safety_info_templates',
  'product_templates',
  'category_param_defs',
] as const

/** 各实体记录数之和（含 `assets`）；`base_snapshots` 不计。 */
export function countRecords(payload: Record<string, unknown>): number {
  return COUNTED_KEYS.reduce((total, key) => {
    const value = payload[key]
    return total + (Array.isArray(value) ? value.length : 0)
  }, 0)
}

/** pack 不得携带 `change_logs`。 */
export function assertPayloadWithoutChangeLogs(payload: Record<string, unknown>): void {
  if ('change_logs' in payload) {
    throw new PackContractError('pack payload 不得包含 change_logs')
  }
}

/** zip 内 `assets/<asset_id><ext>` → `asset_id`。 */
export function assetIdFromPath(path: string): string {
  return path.replace(/\.[^./]+$/, '')
}

/**
 * `includes_assets=true` 时，资产路径（去扩展名）必须与 `payload.assets` 的 `asset_id` 一一对应。
 * 只比对路径，不读二进制，因此调用方可只传 `{ path }`。
 */
export function assertAssetsMatchPayload(
  assets: Array<{ path: string }>,
  payload: Record<string, unknown>,
): void {
  const entries = Array.isArray(payload.assets) ? (payload.assets as Array<Record<string, unknown>>) : []
  const expected = new Set(entries.map((entry) => String(entry.asset_id)))
  const supplied = new Set(assets.map((asset) => assetIdFromPath(asset.path)))

  for (const id of expected) {
    if (!supplied.has(id)) throw new PackContractError(`缺少资产二进制: ${id}`)
  }
  for (const id of supplied) {
    if (!expected.has(id)) throw new PackContractError(`payload 中不存在资产: ${id}`)
  }
}

export function assertPackVersionSupported(manifest: { pack_version: number }): void {
  if (!Number.isInteger(manifest.pack_version) || manifest.pack_version > PACK_VERSION) {
    throw new PackVersionError(`不支持的 pack_version: ${String(manifest.pack_version)}`)
  }
}

export function buildManifest(input: {
  export_type: 'full' | 'changes'
  base_last_seq: number
  includes_assets: boolean
  device_id: string
  app_version: string
  record_count: number
  checksum: string
  created_at?: string
}): AllegroPackManifest {
  return {
    format: 'allegro-pack',
    pack_version: PACK_VERSION,
    export_type: input.export_type,
    base_last_seq: input.base_last_seq,
    record_count: input.record_count,
    includes_assets: input.includes_assets,
    created_at: input.created_at ?? new Date().toISOString(),
    device_id: input.device_id,
    app_version: input.app_version,
    checksum_algorithm: 'sha256' as const,
    checksum: input.checksum,
  }
}
