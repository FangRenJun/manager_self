import type { PackExportType } from '../enums'

export interface PackAssetEntry {
  asset_id: string
  product_id: string
  url: string | null
  checksum: string | null
  size: number | null
  sort_order: number
  is_thumbnail: boolean
  is_ai_generated: boolean
  needs_ai_watermark: boolean
}

export interface AllegroPackManifest {
  format: 'allegro-pack'
  pack_version: number
  export_type: PackExportType
  base_last_seq: number
  record_count: number
  includes_assets: boolean
  created_at: string
  device_id: string
  app_version: string
  checksum_algorithm: 'sha256'
  checksum: string
}
