import JSZip from 'jszip'

import type { AllegroPackManifest } from '../types/pack.types'
import { computeChecksum } from './checksum'
import type { PackAssetBytes, Sha256Fn } from './checksum'
import { assertPackVersionSupported } from './pack-format'

export interface ReadPackResult {
  manifest: AllegroPackManifest
  payload: Record<string, unknown>
  checksum_ok: boolean
  /** `assets/` 下的二进制，`path` 已去掉 `assets/` 前缀（形如 `<asset_id>.<ext>`）。 */
  assets: PackAssetBytes[]
}

async function loadZip(bytes: Uint8Array): Promise<JSZip> {
  return JSZip.loadAsync(bytes)
}

export async function readAllegroPack(
  bytes: Uint8Array,
  options?: { hashFn?: Sha256Fn },
): Promise<ReadPackResult> {
  const zip = await loadZip(bytes)
  const manifestFile = zip.file('manifest.json')
  const payloadFile = zip.file('payload.json')
  if (!manifestFile || !payloadFile) throw new Error('pack 缺少 manifest.json 或 payload.json')

  const manifest = JSON.parse(await manifestFile.async('string')) as AllegroPackManifest
  assertPackVersionSupported(manifest)

  const payloadBytes = new Uint8Array(await payloadFile.async('uint8array'))
  const assets: PackAssetBytes[] = []
  for (const [path, file] of Object.entries(zip.files)) {
    if (file.dir || !path.startsWith('assets/')) continue
    assets.push({ path: path.slice('assets/'.length), bytes: await file.async('uint8array') })
  }

  const payload = JSON.parse(new TextDecoder().decode(payloadBytes)) as Record<string, unknown>
  return {
    manifest,
    payload,
    assets,
    checksum_ok: manifest.checksum === computeChecksum({ data: payloadBytes, assets, hashFn: options?.hashFn }),
  }
}

export async function inspectAllegroPack(bytes: Uint8Array): Promise<AllegroPackManifest> {
  const zip = await loadZip(bytes)
  const manifestFile = zip.file('manifest.json')
  if (!manifestFile) throw new Error('pack 缺少 manifest.json')
  const manifest = JSON.parse(await manifestFile.async('string')) as AllegroPackManifest
  assertPackVersionSupported(manifest)
  return manifest
}
