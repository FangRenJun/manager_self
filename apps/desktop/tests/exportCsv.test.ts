import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import type { ExportEvaluation } from '../electron/services/csvExportService'
import {
  assertExportSize,
  exportFileName,
  previewExport,
} from '../electron/services/csvExportService'
import {
  cancelExportJob,
  createExportJob,
  executeExportJob,
  listExportJobs,
  runExport,
} from '../electron/services/exportJobService'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
const DEVICE = 'dev_test'

let dir = ''
let db: DatabaseSync
let seq = 0

interface SeedOptions {
  sygnatura: string
  name?: string
  categoryId?: string
  categoryPath?: string | null
  categoryParams?: Record<string, unknown>
  priceMinor?: number | null
  stock?: number
  description?: string | null
  gtin?: string | null
  safetyInfoConfirmed?: boolean
  status?: 'draft' | 'ready' | 'exported' | 'archived'
  deletedAt?: string | null
  listingSettings?: string | null
}

/** 直接落库：绕过创建链路，精确控制导出校验关心的字段。 */
function seedProduct(options: SeedOptions): string {
  const productId = `prod_${(seq += 1)}`
  db.prepare(
    `INSERT INTO products
      (product_id, sygnatura, name, category_id, category_path, offer_product_mode, gtin, brand, condition,
       manufacturer_code, price_minor, stock, description, description_language, safety_info,
       safety_info_confirmed, manufacturer_profile_id, responsible_person_profile_id, category_params,
       listing_settings, product_status, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, 'single', ?, 'MarkaX', 'new', 'MPN-1', ?, ?, ?, 'polski', 'Bezpieczny produkt',
              ?, 'mp_1', 'rp_1', ?, ?, ?, ?, ?, ?)`,
  ).run(
    productId,
    options.sygnatura,
    options.name ?? 'Produkt eksportowy',
    options.categoryId ?? '1',
    options.categoryPath === undefined ? 'AGD/Kuchnia' : options.categoryPath,
    options.gtin === undefined ? '5901234123457' : options.gtin,
    options.priceMinor === undefined ? 1250 : options.priceMinor,
    options.stock ?? 5,
    options.description === undefined ? 'Opis tekstowy' : options.description,
    options.safetyInfoConfirmed === false ? 0 : 1,
    JSON.stringify(options.categoryParams ?? {}),
    options.listingSettings === undefined ? '{}' : options.listingSettings,
    options.status ?? 'ready',
    NOW,
    NOW,
    options.deletedAt ?? null,
  )
  return productId
}

function errorCodeOf(fn: () => unknown): string {
  try {
    fn()
    throw new Error('should fail')
  } catch (error) {
    return String((error as { code?: string }).code)
  }
}

function jobCount(): number {
  return Number((db.prepare('SELECT COUNT(*) AS count FROM export_jobs').get() as { count: number }).count)
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-csv-export-'))
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 2')
  db.exec('COMMIT')

  const insertProfile = (table: string, id: string, name: string) =>
    db
      .prepare(`INSERT INTO ${table} (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)`)
      .run(id, name, NOW, NOW)
  insertProfile('manufacturer_profiles', 'mp_1', 'Producent')
  insertProfile('responsible_person_profiles', 'rp_1', 'Osoba odpowiedzialna')

  db.prepare(
    `INSERT INTO category_param_defs (param_id, category_id, label_pl, label_zh, value_type, required, allowed_values, sort_order)
     VALUES ('COLOR', '1', 'Kolor', '颜色', 'string', 0, NULL, 1)`,
  ).run()
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  db.exec('DELETE FROM export_jobs')
  db.exec('DELETE FROM change_logs')
  db.exec('DELETE FROM products')
})

describe('4C 导出校验', () => {
  it('安全信息未确认 → blocked，不生成文件、不建任务', () => {
    const productId = seedProduct({ sygnatura: 'EXP-B1', safetyInfoConfirmed: false })
    const targetPath = join(dir, 'blocked.csv')

    const preview = previewExport(db, [productId])
    expect(preview.can_export).toBe(false)
    expect(preview.blocked).toHaveLength(1)
    expect(preview.blocked[0]?.product_id).toBe(productId)
    expect(preview.blocked[0]?.issues.map((issue) => issue.code)).toContain('SAFETY_NOT_CONFIRMED')
    expect(preview.rows[0]?.blocked).toBe(true)
    expect(preview.rows[0]?.values.EXTERNAL_ID).toBe('EXP-B1')

    expect(errorCodeOf(() => runExport(db, { productIds: [productId], filePath: targetPath }, DEVICE))).toBe(
      'EXPORT_VALIDATION_FAILED',
    )
    expect(existsSync(targetPath)).toBe(false)
    expect(jobCount()).toBe(0)
  })

  it('非 ready 商品与已删除商品都 blocked', () => {
    const draftId = seedProduct({ sygnatura: 'EXP-D1', status: 'draft' })
    const deletedId = seedProduct({ sygnatura: 'EXP-D2', deletedAt: NOW })

    const preview = previewExport(db, [draftId, deletedId])
    expect(preview.can_export).toBe(false)
    const codes = preview.blocked.flatMap((item) => item.issues.map((issue) => issue.code))
    expect(codes).toContain('STATUS_TRANSITION_INVALID')
    expect(codes).toContain('ENTITY_DELETED')
    expect(errorCodeOf(() => runExport(db, { productIds: [draftId], filePath: join(dir, 'x.csv') }, DEVICE))).toBe(
      'EXPORT_VALIDATION_FAILED',
    )
  })

  it('未选择商品 → INPUT_INVALID', () => {
    expect(errorCodeOf(() => previewExport(db, []))).toBe('INPUT_INVALID')
  })

  it('listing_settings 缺失只计 warning，不阻断导出', () => {
    const productId = seedProduct({ sygnatura: 'EXP-W1', listingSettings: null })
    const preview = previewExport(db, [productId])

    expect(preview.can_export).toBe(true)
    expect(preview.warnings_count).toBe(1)
    expect(preview.warnings[0]?.field).toBe('listing_settings')
    expect(preview.blocked).toHaveLength(0)
  })
})

describe('4C 导出文件与任务生命周期', () => {
  it('生成 UTF-8 BOM CSV：价格两位小数、HTML 描述留空、无图片列、含动态参数列', () => {
    const htmlId = seedProduct({
      sygnatura: 'EXP-C1',
      name: 'Produkt HTML',
      priceMinor: 1250,
      stock: 0,
      description: '<p>Opis HTML</p>',
      categoryParams: { COLOR: 'Czerwony' },
    })
    const plainId = seedProduct({
      sygnatura: 'EXP-C2',
      name: 'Produkt tekstowy',
      priceMinor: 99900,
      stock: 7,
      description: 'Zwykły opis',
    })
    const targetPath = join(dir, 'export.csv')

    const job = runExport(db, { productIds: [htmlId, plainId], filePath: targetPath }, DEVICE)
    expect(job.status).toBe('succeeded')
    expect(job.file_path).toBe(targetPath)
    expect(job.finished_at).not.toBeNull()
    expect(job.template_id).toBeNull()
    expect(job.template_version).toBeNull()
    expect(job.selected_count).toBe(2)

    const text = readFileSync(targetPath, 'utf8')
    expect(text.startsWith('\uFEFF')).toBe(true)
    const lines = text.replace(/^\uFEFF/, '').trimEnd().split('\r\n')
    expect(lines[0]).toBe(
      'GTIN,EXTERNAL_ID,NAME,STOCK,PRICE,MPN,DESCRIPTION,CATEGORY,BRAND,category_params.COLOR',
    )
    expect(text).not.toContain('IMAGE1')
    expect(text).not.toContain('AI_COCREATED')
    expect(text).not.toContain('listing_settings')

    const first = lines[1]?.split(',') ?? []
    expect(first[1]).toBe('EXP-C1')
    expect(first[3]).toBe('0')
    expect(first[4]).toBe('12.50')
    expect(first[6]).toBe('')
    expect(first[9]).toBe('Czerwony')

    const second = lines[2]?.split(',') ?? []
    expect(second[1]).toBe('EXP-C2')
    expect(second[4]).toBe('999.00')
    expect(second[6]).toBe('Zwykły opis')
    expect(second[9]).toBe('')
  })

  it('导出成功置 exported 并逐条写字段级日志', () => {
    const first = seedProduct({ sygnatura: 'EXP-S1' })
    const second = seedProduct({ sygnatura: 'EXP-S2' })
    const job = runExport(db, { productIds: [first, second], filePath: join(dir, 'status.csv') }, DEVICE)

    expect(job.status).toBe('succeeded')
    const rows = db
      .prepare('SELECT product_id, product_status FROM products ORDER BY sygnatura')
      .all() as Array<{ product_id: string; product_status: string }>
    expect(rows.every((row) => row.product_status === 'exported')).toBe(true)

    const logs = db
      .prepare("SELECT entity_id, field, old_value, new_value, source FROM change_logs WHERE field = 'product_status'")
      .all() as Array<{ entity_id: string; field: string; old_value: string; new_value: string; source: string }>
    expect(logs).toHaveLength(2)
    expect(logs.map((log) => log.entity_id).sort()).toEqual([first, second].sort())
    expect(logs.every((log) => JSON.parse(log.old_value) === 'ready')).toBe(true)
    expect(logs.every((log) => JSON.parse(log.new_value) === 'exported')).toBe(true)
    expect(logs.every((log) => log.source === 'desktop')).toBe(true)

    const jobs = listExportJobs(db)
    expect(jobs[0]?.job_id).toBe(job.job_id)
    expect(jobs[0]?.warnings_count).toBe(0)
  })

  it('取消 queued 任务：落 cancelled、不产文件、商品仍 ready，且任务不可再执行', () => {
    const productId = seedProduct({ sygnatura: 'EXP-X1' })
    const targetPath = join(dir, 'cancelled.csv')
    const job = createExportJob(db, { productIds: [productId], filePath: targetPath })

    expect(job.status).toBe('queued')
    expect(jobCount()).toBe(1)

    const cancelled = cancelExportJob(db, job.job_id)
    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.finished_at).not.toBeNull()
    expect(existsSync(targetPath)).toBe(false)

    const product = db
      .prepare('SELECT product_status FROM products WHERE product_id = ?')
      .get(productId) as { product_status: string }
    expect(product.product_status).toBe('ready')

    expect(errorCodeOf(() => executeExportJob(db, job.job_id, DEVICE))).toBe('EXPORT_JOB_STATE_INVALID')
    expect(errorCodeOf(() => cancelExportJob(db, job.job_id))).toBe('EXPORT_JOB_STATE_INVALID')
  })

  it('执行失败落 failed 并记录错误原因', () => {
    const productId = seedProduct({ sygnatura: 'EXP-F1' })
    const job = createExportJob(db, { productIds: [productId], filePath: join(dir, 'failed.csv') })

    // 排队后商品被删除：执行时重新校验会阻断
    db.prepare('UPDATE products SET deleted_at = ? WHERE product_id = ?').run(NOW, productId)

    expect(errorCodeOf(() => executeExportJob(db, job.job_id, DEVICE))).toBe('EXPORT_VALIDATION_FAILED')
    const stored = listExportJobs(db)[0]
    expect(stored?.status).toBe('failed')
    expect(stored?.error_message).toContain('导出校验未通过')
    expect(stored?.finished_at).not.toBeNull()

    const product = db
      .prepare('SELECT product_status FROM products WHERE product_id = ?')
      .get(productId) as { product_status: string }
    expect(product.product_status).toBe('ready')
  })

  it('导出超过 10,000 行直接拒绝', () => {
    const evaluation = { passed: new Array(10_001).fill({}) } as unknown as ExportEvaluation
    expect(() => assertExportSize(evaluation, '')).toThrowError(/10,000/)
  })

  it('文件名按 allegro_export_YYYYMMDD_HHmm.csv', () => {
    expect(exportFileName(new Date(2026, 2, 4, 5, 6, 7))).toBe('allegro_export_20260304_0506.csv')
  })
})
