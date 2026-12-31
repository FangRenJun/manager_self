import { describe, expect, it } from 'vitest'

import {
  PACK_SKIP_REASONS,
  checkPackImportGates,
  packFieldValue,
  packLocalEditedKey,
  packLocalEntityKey,
  planPackImport,
  syncFieldNames,
  toPackImportPreview,
} from '../src/index'
import type { AllegroPackManifest, PackImportLocalView, PackLocalEntity } from '../src/index'

const CREATED_AT = '2026-01-01T00:00:00.000Z'

function manifestOf(overrides: Partial<AllegroPackManifest> = {}): AllegroPackManifest {
  return {
    format: 'allegro-pack',
    pack_version: 1,
    export_type: 'full',
    base_last_seq: 0,
    record_count: 1,
    includes_assets: false,
    created_at: CREATED_AT,
    device_id: 'dev_source',
    app_version: '0.1.0',
    checksum_algorithm: 'sha256',
    checksum: 'c'.repeat(64),
    ...overrides,
  }
}

function emptyLocal(): PackImportLocalView {
  return {
    entities: {},
    sygnatura_index: {},
    asset_sort_index: {},
    profile_ids: { manufacturer: [], responsible: [], safety_info: [] },
    local_edited_fields: [],
  }
}

function productEntity(overrides: Partial<PackLocalEntity> & { values: Record<string, unknown> }): PackLocalEntity {
  return {
    entity_type: 'product',
    entity_id: 'p1',
    deleted_at: null,
    sygnatura: 'IMP-001',
    name: 'Produkt A',
    ...overrides,
  }
}

function productPack(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    product_id: 'p1',
    sygnatura: 'IMP-001',
    name: 'Produkt A',
    price: 25.99,
    stock: 3,
    product_status: 'ready',
    safety_info_confirmed: true,
    deleted_at: null,
    ...overrides,
  }
}

function planOf(input: {
  payload?: Record<string, unknown>
  manifest?: AllegroPackManifest | null
  checksumOk?: boolean
  local?: PackImportLocalView | null
  persists?: boolean
  assetsInPack?: Array<{ asset_id: string; zip_path: string }>
  readErrors?: Array<{ code: string; message: string }>
}) {
  const manifest = input.manifest === undefined ? manifestOf() : input.manifest
  return planPackImport({
    file_name: 'pack.allegro-pack',
    manifest,
    payload: input.payload ?? { products: [productPack()] },
    checksum_ok: input.checksumOk ?? true,
    assets_in_pack: input.assetsInPack ?? [],
    persists_asset_files: input.persists ?? true,
    local: input.local === undefined ? emptyLocal() : input.local,
    read_errors: input.readErrors,
  })
}

describe('T194 四道校验门', () => {
  it('format / export_type / checksum / payload 契约各自产出对应错误码', () => {
    const payload = { products: [productPack()] }
    expect(checkPackImportGates({ manifest: manifestOf({ format: 'nope' as never }), payload, checksum_ok: true, asset_zip_paths: [] }))
      .toEqual([{ code: 'PACK_STRUCTURE_INVALID', message: '不是 Allegro 离线包：format=nope' }])

    expect(
      checkPackImportGates({ manifest: manifestOf({ export_type: 'changes' }), payload, checksum_ok: true, asset_zip_paths: [] })[0]
        .code,
    ).toBe('PACK_EXPORT_TYPE_UNSUPPORTED')

    expect(checkPackImportGates({ manifest: manifestOf(), payload, checksum_ok: false, asset_zip_paths: [] })[0].code).toBe(
      'PACK_CHECKSUM_MISMATCH',
    )

    expect(
      checkPackImportGates({ manifest: manifestOf(), payload: { ...payload, change_logs: [] }, checksum_ok: true, asset_zip_paths: [] })[0]
        .code,
    ).toBe('PACK_PAYLOAD_INVALID')

    // includes_assets=true 时二进制必须与 payload.assets 一一对应
    const withAssets = { products: [], assets: [{ asset_id: 'a1', product_id: 'p1' }] }
    expect(
      checkPackImportGates({ manifest: manifestOf({ includes_assets: true }), payload: withAssets, checksum_ok: true, asset_zip_paths: [] })[0]
        .message,
    ).toContain('缺少资产二进制: a1')
  })

  it('任一门不过即整包拒绝：plan 不产出任何判定行，且文件层错误一并透出', () => {
    const plan = planOf({
      payload: { products: [productPack()], change_logs: [] },
      readErrors: [{ code: 'PACK_FILE_MISSING', message: '离线包不存在：pack.allegro-pack' }],
      local: null,
    })
    expect(plan.payload_ok).toBe(false)
    expect(plan.rows).toHaveLength(0)
    expect(plan.entities).toHaveLength(0)
    expect(plan.errors.map((issue) => issue.code)).toEqual(['PACK_FILE_MISSING', 'PACK_PAYLOAD_INVALID'])
    expect(toPackImportPreview(plan).counts).toEqual({ create: 0, update: 0, conflict: 0, skip: 0, warnings: 0 })
  })
})

describe('T195 planner 是纯函数', () => {
  it('同输入两次调用得到完全相同的 plan，且入参未被改写', () => {
    const payload = { products: [productPack()] }
    const local = emptyLocal()
    const snapshot = JSON.stringify({ payload, local })

    const first = planOf({ payload, local })
    const second = planOf({ payload, local })

    expect(second).toEqual(first)
    expect(JSON.stringify({ payload, local })).toBe(snapshot)
    expect(first.rows).toEqual([
      {
        entity_type: 'product',
        entity_id: 'p1',
        key: 'IMP-001',
        name: 'Produkt A',
        action: 'create',
        fields: ['name', 'price', 'stock', 'safety_info_confirmed', 'product_status'],
      },
    ])
  })

  it('校验已通过却缺本地状态视图时显式抛错，不静默降级', () => {
    expect(() => planOf({ local: null })).toThrow(/缺少本地状态视图/)
  })
})

describe('T196 本地是否在包导出后改过，决定采纳还是判冲突', () => {
  const localWith = (edited: boolean, price: number): PackImportLocalView => {
    const view = emptyLocal()
    view.entities[packLocalEntityKey('product', 'p1')] = productEntity({
      values: { name: 'Produkt A', price, stock: 3, product_status: 'ready', safety_info_confirmed: true, deleted_at: null },
    })
    view.sygnatura_index['IMP-001'] = 'p1'
    if (edited) view.local_edited_fields.push(packLocalEditedKey('product', 'p1', 'price'))
    return view
  }

  it('本机没改过 → update，逐字段列出差异', () => {
    const plan = planOf({ local: localWith(false, 10) })
    expect(plan.rows[0]).toMatchObject({ action: 'update', fields: ['price'] })
    expect(plan.entities[0]?.diffs).toEqual([{ field: 'price', local: 10, pack: 25.99, diverged: false }])
  })

  it('本机改过同一字段 → conflict，且绝不覆盖本地值', () => {
    const plan = planOf({ local: localWith(true, 10) })
    expect(plan.rows[0]).toMatchObject({ action: 'conflict', fields: ['price'], reason: '本地在离线包导出后又改过同一字段' })
    expect(plan.entities[0]?.diffs).toEqual([{ field: 'price', local: 10, pack: 25.99, diverged: true }])
  })

  it('本地与包内一致 → UNCHANGED 跳过，不产出实体', () => {
    const plan = planOf({ local: localWith(false, 25.99) })
    expect(plan.rows[0]).toMatchObject({ action: 'skip', reason: PACK_SKIP_REASONS.UNCHANGED, fields: [] })
    expect(plan.entities).toHaveLength(0)
  })
})

describe('T197 persists_asset_files 决定资产二进制口径', () => {
  const assetPayload = {
    products: [productPack()],
    assets: [{ asset_id: 'a1', product_id: 'p1', url: null, sort_order: 0, is_thumbnail: false, is_ai_generated: false, needs_ai_watermark: false }],
  }
  const assetsInPack = [{ asset_id: 'a1', zip_path: 'a1.png' }]
  const manifest = manifestOf({ includes_assets: true })

  it('落二进制的端（桌面）：create 时按本机布局给出 file_path', () => {
    const plan = planOf({ payload: assetPayload, manifest, assetsInPack, persists: true })
    const assetRow = plan.rows.find((row) => row.entity_type === 'asset')
    expect(assetRow).toMatchObject({ action: 'create' })
    expect(plan.assets).toEqual({ total: 1, in_pack: 1, url_only: 0 })
    expect(plan.entities.find((entity) => entity.entity_type === 'asset')?.asset).toMatchObject({
      zip_path: 'a1.png',
      file_path: 'assets/p1/a1.png',
    })
  })

  it('不落二进制的端（移动端）：无 URL 的纯文件图片跳过，written file_path 恒为 null', () => {
    const plan = planOf({ payload: assetPayload, manifest, assetsInPack, persists: false })
    expect(plan.rows.find((row) => row.entity_type === 'asset')).toMatchObject({
      action: 'skip',
      reason: PACK_SKIP_REASONS.ASSET_NO_SOURCE,
    })
    // 计数仍如实反映包内容，另给一条「本机不落盘」警告
    expect(plan.assets.in_pack).toBe(1)
    expect(plan.warnings.some((warning) => warning.includes('仅按元数据导入'))).toBe(true)
  })

  it('不落二进制但有 URL：按元数据建条，file_path 为 null（不违反 assets 的 CHECK）', () => {
    const withUrl = {
      products: [productPack()],
      assets: [{ ...assetPayload.assets[0], url: 'https://example.com/a1.png' }],
    }
    const plan = planOf({ payload: withUrl, manifest, assetsInPack, persists: false })
    const entity = plan.entities.find((item) => item.entity_type === 'asset')
    expect(plan.rows.find((row) => row.entity_type === 'asset')).toMatchObject({ action: 'create' })
    expect(entity?.asset).toMatchObject({ zip_path: 'a1.png', file_path: null })
  })
})

describe('T198 跳过原因逐条可解释', () => {
  it('包内已删除 / 本地已删除 / EXTERNAL_ID 撞车 / 排序位被占', () => {
    expect(planOf({ payload: { products: [productPack({ deleted_at: '2026-02-01T00:00:00.000Z' })] } }).rows[0]).toMatchObject({
      action: 'skip',
      reason: PACK_SKIP_REASONS.PACK_DELETED,
    })

    const deletedLocal = emptyLocal()
    deletedLocal.entities[packLocalEntityKey('product', 'p1')] = productEntity({
      deleted_at: '2026-02-01T00:00:00.000Z',
      values: { name: 'Produkt A', price: 25.99, stock: 3, product_status: 'ready', safety_info_confirmed: true, deleted_at: '2026-02-01T00:00:00.000Z' },
    })
    expect(planOf({ payload: { products: [productPack()] }, local: deletedLocal }).rows[0]).toMatchObject({
      action: 'skip',
      reason: PACK_SKIP_REASONS.LOCAL_DELETED,
    })

    const clash = emptyLocal()
    // 本地没有 p1，但 IMP-001 已被另一个 product_id 占用
    clash.sygnatura_index['IMP-001'] = 'p_other'
    expect(planOf({ payload: { products: [productPack()] }, local: clash }).rows[0]).toMatchObject({
      action: 'skip',
      reason: PACK_SKIP_REASONS.DUPLICATE_SYGNATURA,
    })

    const sortTaken = emptyLocal()
    sortTaken.entities[packLocalEntityKey('product', 'p1')] = productEntity({ values: {} })
    sortTaken.asset_sort_index['p1:0'] = 'a_other'
    const assetPlan = planOf({
      payload: { products: [], assets: [{ asset_id: 'a1', product_id: 'p1', url: 'https://example.com/a1.png', sort_order: 0 }] },
      local: sortTaken,
    })
    expect(assetPlan.rows[0]).toMatchObject({ action: 'skip', reason: PACK_SKIP_REASONS.ASSET_SORT_TAKEN })
  })

  it('所属商品本地不存在且本次不新建 → ASSET_PRODUCT_MISSING；档案缺失即补并给警告', () => {
    const plan = planOf({
      payload: {
        products: [],
        assets: [{ asset_id: 'a1', product_id: 'p_absent', url: 'https://example.com/a1.png', sort_order: 0 }],
        manufacturer_profiles: [{ profile_id: 'mp_9', name: 'Nowy' }],
      },
    })
    expect(plan.rows[0]).toMatchObject({ action: 'skip', reason: PACK_SKIP_REASONS.ASSET_PRODUCT_MISSING })
    expect(plan.missing_profiles.manufacturer).toEqual([{ profile_id: 'mp_9', name: 'Nowy' }])
    expect(toPackImportPreview(plan).missing_profiles.manufacturer).toEqual(['mp_9'])
    expect(plan.warnings.some((warning) => warning.includes('将按 id 新建 1 个'))).toBe(true)
  })
})

describe('T199 同步白名单与值归一', () => {
  it('safety_info_confirmed 在白名单内（否则移动端导出硬门永远过不去），file_path 与快照字段不在', () => {
    const productFields = syncFieldNames('product')
    expect(productFields).toContain('safety_info_confirmed')
    expect(productFields).toContain('deleted_at')
    expect(productFields).not.toContain('file_path')
    expect(productFields).not.toContain('sygnatura_manual_override')
    expect(productFields).not.toContain('manufacturer_snapshot')
    expect(syncFieldNames('asset')).not.toContain('file_path')
  })

  it('包内值按 kind 归一：布尔列的 0/1 与 true/false 等价，price 保持 PLN 领域值', () => {
    expect(packFieldValue('safety_info_confirmed', 1)).toBe(true)
    expect(packFieldValue('safety_info_confirmed', 0)).toBe(false)
    expect(packFieldValue('is_thumbnail', true)).toBe(true)
    expect(packFieldValue('price', 25.99)).toBe(25.99)
    expect(packFieldValue('stock', '3')).toBe(3)
    expect(packFieldValue('category_params', { b: 1, a: [2, 1] })).toEqual({ a: [1, 2], b: 1 })
  })
})
