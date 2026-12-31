import { mapAssetsToPackEntries, validateForExport, writeAllegroPack } from '@allegro/core/web'
import type {
  AllegroPackManifest,
  Asset,
  ExportValidationContext,
  Product,
  ValidationIssue,
} from '@allegro/core/web'

import { mapAssetRow, mapProductRow } from '../db/rows'
import type { MobileDb } from '../db/sqlite'
import type { PackFilePort } from './packFilePort'
import { PACK_FILE_EXTENSION } from './packFilePort'

/** 与桌面 `EXPORTABLE_STATUSES` 同一份口径。 */
const EXPORTABLE_STATUSES = ['ready', 'exported'] as const

/** 与桌面 `packExportService.packFileName` 同名同格式，便于两端产出的包一眼可辨。 */
export function packFileName(date: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}`
  return `allegro_pack_${day}_${time}${PACK_FILE_EXTENSION}`
}

export interface MobilePackExportContext {
  deviceId: string
  appVersion: string
  fileName?: string
}

export interface MobilePackExportPreview {
  /** 未删除且状态可导出的商品数（进入校验的候选）。 */
  candidate_count: number
  products: Product[]
  blocked: Array<{ product_id: string; sygnatura: string; issues: ValidationIssue[] }>
  warnings: ValidationIssue[]
  asset_count: number
  /** 有阻断项时为 false：不产文件、不分享。 */
  ok: boolean
}

export interface MobilePackExportResult {
  file_name: string
  uri: string
  size: number
  sha256: string
  record_count: number
  product_count: number
  asset_count: number
  /** 移动端恒为 false：本机从不持有图片二进制。 */
  includes_assets: false
  shared: boolean
}

async function loadCandidateProducts(db: MobileDb): Promise<Product[]> {
  const placeholders = EXPORTABLE_STATUSES.map(() => '?').join(', ')
  const rows = await db.query(
    `SELECT * FROM products
     WHERE deleted_at IS NULL AND product_status IN (${placeholders})
     ORDER BY sygnatura`,
    [...EXPORTABLE_STATUSES],
  )
  return rows.map(mapProductRow)
}

async function loadAssets(db: MobileDb, productIds: string[]): Promise<Asset[]> {
  if (productIds.length === 0) return []
  const placeholders = productIds.map(() => '?').join(', ')
  const rows = await db.query(
    `SELECT * FROM assets WHERE deleted_at IS NULL AND product_id IN (${placeholders})
     ORDER BY product_id, sort_order`,
    productIds,
  )
  return rows.map(mapAssetRow)
}

/**
 * 移动端导出校验上下文。
 *
 * 有意省略 `profileExists`：档案是引用数据，不随同步下发（02 §3.3 移动端不编辑档案），
 * 移动端本地档案表恒为空，做这道检查只会把每个商品都判成 `PROFILE_MISSING`。
 * 档案引用是否有效的权威判定留在桌面（CSV 导出 / 桌面离线包导出）。
 * `defsByCategory` 同理：`category_param_defs` 不下发，为空时 `validateProduct` 会跳过整段类目参数校验。
 */
export async function buildMobileExportContext(db: MobileDb): Promise<ExportValidationContext> {
  // 传空表会让 `validateProduct` 跳过整段类目参数校验；若哪天口径变了、表里真有行，
  // 静默跳过比报错危险，所以这里显式失败。
  const defs = await db.query('SELECT param_id FROM category_param_defs LIMIT 1')
  if (defs.length > 0) {
    throw new Error('移动端出现类目参数定义：导出校验口径需要重新确认（按空表处理会跳过类目参数校验）')
  }
  return { defsByCategory: {} }
}

/** 导出前校验：候选商品逐个过 `validateForExport`，有阻断项则整包不产出。 */
export async function previewMobilePackExport(db: MobileDb): Promise<MobilePackExportPreview> {
  const candidates = await loadCandidateProducts(db)
  const result = validateForExport(candidates, await buildMobileExportContext(db))
  const passedIds = new Set(result.passed)
  const products = candidates.filter((product) => passedIds.has(product.product_id))
  const assets = await loadAssets(db, products.map((product) => product.product_id))
  return {
    candidate_count: candidates.length,
    products,
    blocked: result.blocked,
    warnings: result.warnings,
    asset_count: mapAssetsToPackEntries(assets).length,
    ok: result.blocked.length === 0 && products.length > 0,
  }
}

/**
 * 组装 payload。移动端不含图片二进制、不含变更日志（`writeAllegroPack` 内部会断言）。
 * 档案/安全信息模板按桌面导出的同一组列取，保证桌面导入时能原样建条。
 */
export async function buildMobilePackPayload(
  db: MobileDb,
  products: Product[],
): Promise<Record<string, unknown>> {
  const assets = await loadAssets(db, products.map((product) => product.product_id))
  const pick = async (sql: string): Promise<Array<Record<string, unknown>>> => db.query(sql)
  return {
    products,
    assets: mapAssetsToPackEntries(assets),
    manufacturer_profiles: await pick(
      'SELECT profile_id, name, address_line, postal_city, country, email, phone FROM manufacturer_profiles',
    ),
    responsible_person_profiles: await pick(
      'SELECT profile_id, name, address_line, postal_city, country, email, phone FROM responsible_person_profiles',
    ),
    safety_info_templates: await pick(
      'SELECT template_id, name, category_scope, content_pl, requires_manual_confirm FROM safety_info_templates',
    ),
    // 模板与类目参数定义不下发到移动端，恒为空；保留键以维持与桌面一致的 payload 形状
    product_templates: [],
    category_param_defs: [],
  }
}

/** 生成离线包字节（不落盘），供导出+分享与测试分别使用。 */
export async function buildMobilePackBytes(
  db: MobileDb,
  ctx: MobilePackExportContext,
): Promise<{ bytes: Uint8Array; manifest: AllegroPackManifest; preview: MobilePackExportPreview }> {
  const preview = await previewMobilePackExport(db)
  if (preview.blocked.length > 0) {
    const first = preview.blocked[0]
    throw new Error(
      `导出校验未通过：${first.sygnatura || first.product_id} ${first.issues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.message)
        .join('；')}`,
    )
  }
  if (preview.products.length === 0) throw new Error('没有可导出的商品（需未删除且状态为 ready / exported）')

  const { bytes, manifest } = await writeAllegroPack({
    payload: await buildMobilePackPayload(db, preview.products),
    export_type: 'full',
    base_last_seq: 0,
    includes_assets: false,
    device_id: ctx.deviceId,
    app_version: ctx.appVersion,
  })
  return { bytes, manifest, preview }
}

/** 导出到缓存目录并交系统分享；`share=false` 时只落文件。 */
export async function exportMobilePack(
  db: MobileDb,
  ctx: MobilePackExportContext,
  port: PackFilePort,
  options: { share?: boolean } = {},
): Promise<MobilePackExportResult> {
  const { bytes, manifest, preview } = await buildMobilePackBytes(db, ctx)
  const fileName = ctx.fileName ?? packFileName()
  const uri = await port.writePack(fileName, bytes)
  const shouldShare = options.share !== false
  if (shouldShare) await port.share(uri, fileName)
  return {
    file_name: fileName,
    uri,
    size: bytes.byteLength,
    sha256: manifest.checksum,
    record_count: manifest.record_count,
    product_count: preview.products.length,
    asset_count: preview.asset_count,
    includes_assets: false,
    shared: shouldShare,
  }
}
