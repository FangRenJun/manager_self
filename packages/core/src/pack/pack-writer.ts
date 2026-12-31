import JSZip from 'jszip'

import type { AllegroPackManifest } from '../types/pack.types'
import { canonicalJson, computeChecksum } from './checksum'
import type { PackAssetBytes, Sha256Fn } from './checksum'
import {
  assertAssetsMatchPayload,
  assertPayloadWithoutChangeLogs,
  buildManifest,
  countRecords,
  PackContractError,
} from './pack-format'

export interface WritePackInput {
  payload: Record<string, unknown>
  export_type: 'full' | 'changes'
  base_last_seq: number
  includes_assets: boolean
  device_id: string
  app_version: string
  /** `includes_assets=true` 时必填，路径需与 `payload.assets` 的 `asset_id` 对应。 */
  assets?: PackAssetBytes[]
  hashFn?: Sha256Fn
  created_at?: string
}

export async function writeAllegroPack(
  input: WritePackInput,
): Promise<{ bytes: Uint8Array; manifest: AllegroPackManifest }> {
  assertPayloadWithoutChangeLogs(input.payload)

  const payloadBytes = new TextEncoder().encode(canonicalJson(input.payload))
  const assets = input.includes_assets ? (input.assets ?? []) : []
  if (input.includes_assets) {
    if (!input.assets) throw new PackContractError('includes_assets=true 时必须提供 assets')
    assertAssetsMatchPayload(input.assets, input.payload)
  }
  const checksum = computeChecksum({ data: payloadBytes, assets, hashFn: input.hashFn })

  const manifest = buildManifest({
    export_type: input.export_type,
    base_last_seq: input.base_last_seq,
    includes_assets: input.includes_assets,
    device_id: input.device_id,
    app_version: input.app_version,
    record_count: countRecords(input.payload),
    checksum,
    created_at: input.created_at,
  })

  const zip = new JSZip()
  zip.file('manifest.json', JSON.stringify(manifest))
  zip.file('payload.json', payloadBytes)
  for (const asset of assets) zip.file(`assets/${asset.path}`, asset.bytes)

  const bytes = await zip.generateAsync({ type: 'uint8array' })
  return { bytes, manifest }
}
