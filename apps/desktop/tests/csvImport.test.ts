import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  commitImport,
  inspectCsv,
  previewImport,
} from '../electron/services/csvImportService'
import { deleteMapping, listMappings, saveMapping } from '../electron/services/mappingService'
import { createProduct } from '../electron/services/productWriteService'
import { createTemplate } from '../electron/services/templateWriteService'
import { guessFieldMap, mappingMatchesSignature, missingRequiredTargets, toPlainFieldMap } from '../src/util/csv-import'

const schemaSql = readFileSync(join(__dirname, '../../../packages/core/src/db/schema.sql'), 'utf8')
const NOW = '2026-01-01T00:00:00.000Z'
const DEVICE = 'dev_test'

const HEADERS = [
  'GTIN',
  'EXTERNAL_ID',
  'NAME',
  'STOCK',
  'PRICE',
  'MPN',
  'DESCRIPTION',
  'CATEGORY',
  'BRAND',
]

const FIELD_MAP: Record<string, string> = {
  GTIN: 'gtin',
  EXTERNAL_ID: 'sygnatura',
  NAME: 'name',
  STOCK: 'stock',
  PRICE: 'price',
  MPN: 'manufacturer_code',
  DESCRIPTION: 'description',
  CATEGORY: 'category_path',
  BRAND: 'brand',
}

let dir = ''
let db: DatabaseSync
let fileSeq = 0

function writeCsv(rows: string[][], options: { delimiter?: ',' | ';'; bom?: boolean } = {}): string {
  const delimiter = options.delimiter ?? ','
  const escape = (value: string) =>
    /[",;\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  const text = [HEADERS.join(delimiter), ...rows.map((row) => row.map(escape).join(delimiter))].join(
    '\r\n',
  )
  const filePath = join(dir, `import-${(fileSeq += 1)}.csv`)
  writeFileSync(filePath, `${options.bom ? '\uFEFF' : ''}${text}\r\n`, 'utf8')
  return filePath
}

function row(overrides: Partial<Record<number, string>> = {}): string[] {
  const base = [
    '5901234123457',
    'IMP-001',
    'Produkt A',
    '5',
    '12.50',
    'MPN-1',
    'Opis A',
    'AGD/Kuchnia',
    'MarkaX',
  ]
  return base.map((value, index) => overrides[index] ?? value)
}

function findProduct(sygnatura: string): Record<string, unknown> | undefined {
  return db.prepare('SELECT * FROM products WHERE sygnatura = ?').get(sygnatura) as
    | Record<string, unknown>
    | undefined
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'allegro-csv-import-'))
  db = new DatabaseSync(join(dir, 'test.sqlite'))
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('BEGIN')
  db.exec(schemaSql)
  db.exec('PRAGMA user_version = 2')
  db.exec('COMMIT')
})

afterAll(() => {
  db.close()
  rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  db.exec('DELETE FROM export_jobs')
  db.exec('DELETE FROM product_templates')
  db.exec('DELETE FROM products')
  db.exec('DELETE FROM change_logs')
  db.exec('DELETE FROM import_mappings')
  db.exec('DELETE FROM code_counters')
})

describe('4B CSV 检测', () => {
  it('识别 UTF-8 BOM 与 `;` 分隔符，返回表头签名与前几行样例', () => {
    const filePath = writeCsv([row(), row({ 1: 'IMP-002' })], { delimiter: ';', bom: true })
    const result = inspectCsv({ filePath })

    expect(result.encoding).toBe('utf-8-bom')
    expect(result.delimiter).toBe(';')
    expect(result.headers).toEqual(HEADERS)
    expect(result.header_signature).toEqual(HEADERS)
    expect(result.total_rows).toBe(2)
    expect(result.sample_rows).toHaveLength(2)
    expect(result.sample_rows[1]?.[1]).toBe('IMP-002')
  })

  it('手动覆盖分隔符生效；重复列名直接拒绝', () => {
    const filePath = writeCsv([row()], { delimiter: ';' })
    expect(inspectCsv({ filePath, delimiter: ',' }).headers[0]).toBe(HEADERS.join(';'))

    const dupPath = join(dir, 'dup.csv')
    writeFileSync(dupPath, 'NAME,NAME\nA,B\n', 'utf8')
    expect(() => inspectCsv({ filePath: dupPath })).toThrowError(/重复列名/)
  })

  it('编码固定按 BOM 自动识别；非 UTF-8 字节报 CSV_ENCODING_UNSUPPORTED', () => {
    const plain = writeCsv([row()])
    expect(inspectCsv({ filePath: plain }).encoding).toBe('utf-8')

    const cp1250 = join(dir, 'cp1250.csv')
    // 0xB1 在 CP1250 是 `ą`，不是合法 UTF-8
    writeFileSync(cp1250, Buffer.from([0x4e, 0x61, 0x7a, 0x77, 0xb1]))
    try {
      inspectCsv({ filePath: cp1250 })
      throw new Error('should fail')
    } catch (error) {
      expect((error as { code?: string }).code).toBe('CSV_ENCODING_UNSUPPORTED')
    }
  })
})

describe('4B 预览与导入语义', () => {
  async function seedExisting(): Promise<void> {
    await createProduct(
      db,
      { name: '已有商品', category_id: '1', sygnatura: 'IMP-002', price: 10, gtin: '5901234123457', brand: 'X' },
      DEVICE,
    )
    await createProduct(
      db,
      { name: '已删除商品', category_id: '1', sygnatura: 'IMP-003', price: 10, gtin: '5901234123457', brand: 'X' },
      DEVICE,
    )
    db.prepare('UPDATE products SET deleted_at = ? WHERE sygnatura = ?').run(NOW, 'IMP-003')
    db.exec('DELETE FROM change_logs')
  }

  it('已存在未删除 → 跳过；已删除 → 冲突；文件内重复 → 跳过', async () => {
    await seedExisting()
    const filePath = writeCsv([row(), row({ 1: 'IMP-002' }), row({ 1: 'IMP-003' }), row({ 1: 'IMP-004' }), row({ 1: 'IMP-004' })])

    const preview = previewImport(db, { filePath, fieldMap: FIELD_MAP })
    expect(preview.total).toBe(5)
    expect(preview.preview_rows.map((item) => item.status)).toEqual([
      'ok',
      'duplicate',
      'conflict',
      'ok',
      'duplicate',
    ])
    expect(preview.error_count).toBe(0)
    expect(preview.duplicate_count).toBe(2)
    expect(preview.conflict_count).toBe(1)
  })

  it('提交按行写入：成功行写 source=import 的 create 日志，失败行进错误报告', async () => {
    await seedExisting()
    const filePath = writeCsv([row(), row({ 1: 'IMP-002' }), row({ 1: 'IMP-003' }), row({ 1: 'IMP-004' }), row({ 1: 'IMP-004' })])

    const result = await commitImport(db, { filePath, fieldMap: FIELD_MAP }, DEVICE)
    expect(result.created).toBe(2)
    expect(result.failed).toBe(3)
    expect(result.errors.map((issue) => issue.code)).toEqual([
      'SYGNATURA_DUPLICATE',
      'SYGNATURA_DUPLICATE',
      'SYGNATURA_DUPLICATE',
    ])
    expect(result.errors.every((issue) => issue.csv_column === 'EXTERNAL_ID')).toBe(true)

    const created = findProduct('IMP-001')
    expect(created).toBeTruthy()
    expect(Number(created?.price_minor)).toBe(1250)
    expect(findProduct('IMP-004')).toBeTruthy()

    // 不复活已删除商品，也不覆盖其内容
    const deleted = findProduct('IMP-003')
    expect(deleted?.deleted_at).toBe(NOW)
    expect(deleted?.name).toBe('已删除商品')
    expect(findProduct('IMP-002')?.name).toBe('已有商品')

    const logs = db
      .prepare("SELECT entity_id, field, source, new_value FROM change_logs WHERE action = 'create'")
      .all() as Array<{ entity_id: string; field: string; source: string; new_value: string }>
    expect(logs).toHaveLength(2)
    expect(logs.every((log) => log.source === 'import')).toBe(true)
    expect(logs.every((log) => log.field === '__entity__')).toBe(true)
    expect(logs.map((log) => JSON.parse(log.new_value).sygnatura).sort()).toEqual(['IMP-001', 'IMP-004'])
    expect(logs[0]?.entity_id).toBe(created?.product_id)
  })

  it('CATEGORY 空值不阻断（warning + 空值落库），STOCK 空值按 0', async () => {
    const filePath = writeCsv([row({ 1: 'IMP-C1', 3: '', 7: '' })])

    const preview = previewImport(db, { filePath, fieldMap: FIELD_MAP })
    expect(preview.preview_rows[0]?.status).toBe('ok')
    expect(
      preview.preview_rows[0]?.issues
        .filter((issue) => issue.severity === 'warning')
        .map((issue) => issue.field),
    ).toEqual(['stock', 'category_path'])
    expect(preview.error_count).toBe(0)

    const result = await commitImport(db, { filePath, fieldMap: FIELD_MAP }, DEVICE)
    expect(result.created).toBe(1)

    const product = findProduct('IMP-C1')
    expect(product?.category_path).toBeNull()
    expect(product?.category_id).toBeNull()
    expect(Number(product?.stock)).toBe(0)
  })

  it('套模板只补空字段，price / gtin / safety_info 不被写入', async () => {
    const template = createTemplate(
      db,
      {
        name: '导入补空模板',
        template_type: 'global',
        priority: 10,
        match_rules: {},
        defaults: { brand: 'Marka z szablonu', description: 'Opis z szablonu' },
        category_defaults: {},
        field_policies: { brand: 'default_value', description: 'default_value' },
        manufacturer_profile_id: null,
        responsible_person_profile_id: null,
        safety_info_template_id: null,
      },
      DEVICE,
    )
    void template

    const filePath = writeCsv([
      row({ 1: 'IMP-T1', 5: '', 6: '', 8: '' }),
      row({ 1: 'IMP-T2', 6: 'Opis z CSV', 8: 'Marka z CSV' }),
    ])

    const result = await commitImport(
      db,
      { filePath, fieldMap: FIELD_MAP, applyTemplateId: template.template_id },
      DEVICE,
    )
    expect(result.created).toBe(2)

    const filled = findProduct('IMP-T1')
    expect(filled?.brand).toBe('Marka z szablonu')
    expect(filled?.description).toBe('Opis z szablonu')
    expect(Number(filled?.price_minor)).toBe(1250)
    expect(filled?.gtin).toBe('5901234123457')
    expect(filled?.safety_info).toBeNull()
    expect(Number(filled?.safety_info_confirmed)).toBe(0)

    const kept = findProduct('IMP-T2')
    expect(kept?.brand).toBe('Marka z CSV')
    expect(kept?.description).toBe('Opis z CSV')
  })

  it('非法 field_map 与缺失必填列被拒（CSV_MAPPING_INVALID）', () => {
    const filePath = writeCsv([row()])

    expect(() =>
      previewImport(db, { filePath, fieldMap: { ...FIELD_MAP, EXTRA: 'not_a_field' } }),
    ).toThrowError(/字段映射目标非法/)

    const { NAME, ...missingName } = FIELD_MAP
    void NAME
    expect(() => previewImport(db, { filePath, fieldMap: missingName })).toThrowError(/缺少必填列映射/)
  })
})

describe('4B 映射库', () => {
  it('保存后可列出，签名可命中；非法目标被拒；删除生效', () => {
    expect(() => saveMapping(db, {
      name: '非法映射',
      encoding: 'utf-8',
      delimiter: ',',
      headerSignature: HEADERS,
      fieldMap: { ...FIELD_MAP, EXTRA: 'not_a_field' },
    })).toThrowError(/字段映射目标非法/)

    const saved = saveMapping(db, {
      name: '官方模板',
      encoding: 'utf-8-bom',
      delimiter: ';',
      headerSignature: HEADERS,
      fieldMap: FIELD_MAP,
    })
    expect(saved.mapping_id).toBeTruthy()
    expect(saved.header_signature).toEqual(HEADERS)

    const listed = listMappings(db)
    expect(listed).toHaveLength(1)
    expect(listed[0]?.field_map.EXTERNAL_ID).toBe('sygnatura')
    expect(mappingMatchesSignature(listed[0]!, HEADERS)).toBe(true)
    expect(mappingMatchesSignature(listed[0]!, [...HEADERS].reverse())).toBe(false)

    deleteMapping(db, saved.mapping_id)
    expect(listMappings(db)).toHaveLength(0)
  })
})

describe('4B 渲染层辅助', () => {
  it('按官方表头猜映射：图片列/上架设置列忽略，未知列归 category_params', () => {
    const map = guessFieldMap([...HEADERS, 'IMAGE1', 'AI_COCREATED', 'COLOR'])
    expect(map.EXTERNAL_ID).toBe('sygnatura')
    expect(map.MPN).toBe('manufacturer_code')
    expect(map.CATEGORY).toBe('category_path')
    expect(map.IMAGE1).toBe('__ignore__')
    expect(map.AI_COCREATED).toBe('__ignore__')
    expect(map.COLOR).toBe('category_params.COLOR')
  })

  it('CATEGORY 不在必填映射清单内', () => {
    const map = guessFieldMap(['GTIN', 'EXTERNAL_ID', 'NAME', 'STOCK', 'PRICE', 'BRAND'])
    expect(missingRequiredTargets(map)).toEqual([])
  })

  it('toPlainFieldMap 去掉空列名与空目标（不把 Proxy 传进 IPC）', () => {
    expect(toPlainFieldMap({ NAME: 'name', '  ': 'brand', EMPTY: '', COLOR: ' category_params.COLOR ' })).toEqual({
      NAME: 'name',
      COLOR: 'category_params.COLOR',
    })
  })
})
