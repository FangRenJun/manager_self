import { describe, expect, it } from 'vitest'

import {
  CSV_IGNORE_TARGET,
  EXPORT_ERROR_HEADERS,
  FIXED_EXPORT_COLUMNS,
  IMPORT_ERROR_HEADERS,
  buildExportErrorReportCsv,
  buildExportRow,
  buildImportErrorReportCsv,
  decodeCsvBytes,
  detectDelimiter,
  exportErrorFileName,
  formatDescriptionForCsv,
  formatExportCell,
  formatMultiValue,
  formatPriceForCsv,
  importErrorFileName,
  parseCsv,
  parseMultiValue,
  resolveFieldTarget,
  validateFieldMap,
} from '../src/csv'
import type { ExportProduct } from '../src/csv'

function product(overrides: Partial<ExportProduct> = {}): ExportProduct {
  return {
    gtin: '5901234123457',
    sygnatura: 'AGD-ZMYW15',
    name: 'Zmywarka 60 cm, A+++',
    stock: 1000,
    price: 2499,
    manufacturer_code: 'DFX-9082-A',
    description: 'Opis produktu',
    category_path: 'AGD Duże/Kuchnia',
    brand: 'HomeLux',
    category_params: {},
    ...overrides,
  }
}

describe('4A CSV 解析（RFC4180）', () => {
  it('引号包裹的逗号不拆列', () => {
    const result = parseCsv('NAME,PRICE\n"Zmywarka 60 cm, A+++",2499\n')
    expect(result.headers).toEqual(['NAME', 'PRICE'])
    expect(result.rows).toEqual([['Zmywarka 60 cm, A+++', '2499']])
  })

  it('`""` 转义为一个引号', () => {
    const result = parseCsv('DESCRIPTION\n"powiedz ""czesc"""\n')
    expect(result.rows[0]?.[0]).toBe('powiedz "czesc"')
  })

  it('引号内换行保留在同一单元格', () => {
    const result = parseCsv('A,B\n"linia1\nlinia2",x\n')
    expect(result.rows[0]).toEqual(['linia1\nlinia2', 'x'])
  })

  it('CRLF 与结尾换行不多出行', () => {
    const result = parseCsv('A,B\r\n1,2\r\n')
    expect(result.rows).toEqual([['1', '2']])
  })

  it('剥离 BOM 并按引号外计数识别 `;`', () => {
    const text = '\uFEFF"a,b";c\r\n1;2\r\n'
    expect(detectDelimiter(text)).toBe(';')
    const result = parseCsv(text)
    expect(result.delimiter).toBe(';')
    expect(result.headers).toEqual(['a,b', 'c'])
    expect(result.rows).toEqual([['1', '2']])
  })

  it('手动覆盖分隔符生效', () => {
    expect(parseCsv('a;b\n1;2', { delimiter: ';' }).rows).toEqual([['1', '2']])
  })
})

describe('4A CSV 编码识别', () => {
  it('识别 UTF-8 BOM 并去掉 BOM', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x41, 0x42])
    const decoded = decodeCsvBytes(bytes)
    expect(decoded.encoding).toBe('utf-8-bom')
    expect(decoded.text).toBe('AB')
  })

  it('CP1250 字节直接报错，不静默替换', () => {
    // 0xB1 在 CP1250 是 `ą`，不是合法 UTF-8
    const bytes = new Uint8Array([0x4e, 0x61, 0x7a, 0x77, 0xb1])
    expect(() => decodeCsvBytes(bytes)).toThrow(/CSV_ENCODING_UNSUPPORTED/)
  })
})

describe('4A field_map 校验', () => {
  it('允许商品字段、category_params.* 与 __ignore__', () => {
    expect(resolveFieldTarget('name')).toEqual({ kind: 'product', field: 'name' })
    expect(resolveFieldTarget('category_params.COLOR')).toEqual({
      kind: 'category_param',
      paramId: 'COLOR',
    })
    expect(resolveFieldTarget(CSV_IGNORE_TARGET)).toEqual({ kind: 'ignore' })
    const result = validateFieldMap({
      NAME: 'name',
      'Kolor': 'category_params.COLOR',
      IMAGE1: CSV_IGNORE_TARGET,
    })
    expect(result.ok).toBe(true)
  })

  it('未知目标报 CSV_MAPPING_INVALID 并列出非法键', () => {
    const result = validateFieldMap({ NAME: 'name', IMAGE1: 'image1', KOLOR: 'category_params.' })
    expect(result.ok).toBe(false)
    const issue = result.issues.find((item) => item.code === 'CSV_MAPPING_INVALID')
    expect(issue).toBeTruthy()
    expect(issue?.context?.invalid_keys).toEqual(['IMAGE1', 'KOLOR'])
  })
})

describe('4A 导出列与值格式化', () => {
  it('PRICE 固定两位小数', () => {
    expect(formatPriceForCsv(2499)).toBe('2499.00')
    expect(formatPriceForCsv(119.5)).toBe('119.50')
    expect(formatPriceForCsv(5590.45)).toBe('5590.45')
    expect(formatPriceForCsv(null)).toBe('')
  })

  it('多值导出无空格，导入容忍两侧空格且 `/` 不拆', () => {
    expect(formatMultiValue(['Aluminium', 'Plastik'])).toBe('Aluminium|Plastik')
    expect(parseMultiValue('Aluminium | Plastik')).toEqual(['Aluminium', 'Plastik'])
    expect(parseMultiValue('Stal nierdzewna 18/10')).toEqual(['Stal nierdzewna 18/10'])
  })

  it('DESCRIPTION 含 HTML 时留空，纯文本原样输出', () => {
    expect(formatDescriptionForCsv('<p>Opis</p>')).toBe('')
    expect(formatDescriptionForCsv('<strong>x</strong> tekst')).toBe('')
    expect(formatDescriptionForCsv('Opis z A+++ i 60 cm')).toBe('Opis z A+++ i 60 cm')
    expect(formatDescriptionForCsv(null)).toBe('')
  })

  it('固定列不含图片与上架设置，动态参数列可取值', () => {
    expect(FIXED_EXPORT_COLUMNS).toEqual([
      'GTIN',
      'EXTERNAL_ID',
      'NAME',
      'STOCK',
      'PRICE',
      'MPN',
      'DESCRIPTION',
      'CATEGORY',
      'BRAND',
    ])
    const columns: readonly string[] = FIXED_EXPORT_COLUMNS
    expect(columns.some((column) => column.startsWith('IMAGE') || column === 'AI_COCREATED')).toBe(false)
    expect(columns).not.toContain('LISTING_SETTINGS')

    const row = buildExportRow(
      product({ category_params: { MATERIAL: ['Aluminium', 'Plastik'], COLOR: 'Biały' } }),
      [...FIXED_EXPORT_COLUMNS, 'category_params.MATERIAL', 'category_params.COLOR', 'category_params.SIZE'],
    )
    expect(row).toEqual([
      '5901234123457',
      'AGD-ZMYW15',
      'Zmywarka 60 cm, A+++',
      '1000',
      '2499.00',
      'DFX-9082-A',
      'Opis produktu',
      'AGD Duże/Kuchnia',
      'HomeLux',
      'Aluminium|Plastik',
      'Biały',
      '',
    ])
    expect(formatExportCell(product({ price: null, gtin: null }), 'PRICE')).toBe('')
    expect(formatExportCell(product({ gtin: null }), 'GTIN')).toBe('')
  })
})

describe('4A 错误报告序列化', () => {
  const issues = [
    {
      row: 2,
      csv_column: 'PRICE',
      field: 'price',
      code: 'PRICE_INVALID',
      message: '价格非法, 含逗号与 "引号"',
      raw_value: 'abc',
    },
    {
      row: 3,
      csv_column: 'GTIN',
      field: 'gtin',
      code: 'REQUIRED_MISSING',
      message: '缺少 GTIN',
      raw_value: '',
    },
  ]

  it('六列、BOM 开头、按 RFC4180 转义', () => {
    const csv = buildImportErrorReportCsv(issues)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    const parsed = parseCsv(csv.slice(1))
    expect(parsed.headers).toEqual([...IMPORT_ERROR_HEADERS])
    expect(parsed.rows).toHaveLength(2)
    expect(parsed.rows[0]).toEqual([
      '2',
      'PRICE',
      'price',
      'PRICE_INVALID',
      '价格非法, 含逗号与 "引号"',
      'abc',
    ])
    expect(parsed.rows[1]?.[5]).toBe('')
  })

  it('BOM 往返：字节解码后仍识别为 utf-8-bom', () => {
    const bytes = new TextEncoder().encode(buildImportErrorReportCsv(issues))
    const decoded = decodeCsvBytes(bytes)
    expect(decoded.encoding).toBe('utf-8-bom')
    expect(parseCsv(decoded.text).headers).toEqual([...IMPORT_ERROR_HEADERS])
  })

  it('文件名格式 import_errors_YYYYMMDD_HHmmss.csv', () => {
    expect(importErrorFileName(new Date(2026, 11, 27, 9, 5, 3))).toBe('import_errors_20261227_090503.csv')
  })
})

describe('6A 导出错误报告序列化', () => {
  const blocked = [
    {
      product_id: 'p1',
      sygnatura: 'EXP-001',
      issues: [
        { code: 'SAFETY_NOT_CONFIRMED', message: '安全信息必须人工确认', field: 'safety_info_confirmed' },
        { code: 'PRICE_INVALID, 含逗号', message: '价格非法, 含逗号与 "引号"', field: null },
      ],
    },
    {
      product_id: 'p2',
      issues: [{ code: 'REQUIRED_MISSING', message: '缺少 GTIN' }],
    },
  ]

  it('T214 五列、BOM 开头、逐 issue 展开并转义', () => {
    const csv = buildExportErrorReportCsv(blocked)
    expect(csv.startsWith('﻿')).toBe(true)
    const parsed = parseCsv(csv.slice(1))
    expect(parsed.headers).toEqual([...EXPORT_ERROR_HEADERS])
    expect(parsed.rows).toHaveLength(3)
    expect(parsed.rows[0]).toEqual(['p1', 'EXP-001', 'safety_info_confirmed', 'SAFETY_NOT_CONFIRMED', '安全信息必须人工确认'])
    expect(parsed.rows[1]).toEqual(['p1', 'EXP-001', '', 'PRICE_INVALID, 含逗号', '价格非法, 含逗号与 "引号"'])
    expect(parsed.rows[2]).toEqual(['p2', '', '', 'REQUIRED_MISSING', '缺少 GTIN'])
  })

  it('T215 BOM 往返与空输入只有表头', () => {
    const bytes = new TextEncoder().encode(buildExportErrorReportCsv(blocked))
    const decoded = decodeCsvBytes(bytes)
    expect(decoded.encoding).toBe('utf-8-bom')
    expect(parseCsv(decoded.text).headers).toEqual([...EXPORT_ERROR_HEADERS])
    expect(buildExportErrorReportCsv([])).toBe(`﻿${EXPORT_ERROR_HEADERS.join(',')}\r\n`)
    expect(exportErrorFileName(new Date(2026, 11, 27, 9, 5, 3))).toBe('export_errors_20261227_090503.csv')
  })
})
