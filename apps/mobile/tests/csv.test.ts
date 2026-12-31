import { beforeAll, describe, expect, it } from 'vitest'

import type { MobileDb } from '../src/db/sqlite'
import { createReadyDb } from './helpers/nodeDb'
import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import { installWebSha256 } from '../src/sync/sha256'
import {
  evaluateExport,
  exportFileName,
  previewExport,
  runExport,
  serializeExportCsv,
} from '../src/repositories/csvExport'
import { deleteMapping, listMappings, saveMapping } from '../src/repositories/csvMapping'
import {
  buildImportErrorReportCsv,
  commitImport,
  inspectCsv,
  previewImport,
} from '../src/repositories/csvImport'
import type { CsvFilePort } from '../src/repositories/csvFilePort'
import { guessFieldMap } from '../src/util/csv-mapping'

// 渲染层禁止 node:crypto：core 的 checksum 路径需要纯 JS sha256（生产在 main.ts 注入）
beforeAll(() => {
  installWebSha256()
})

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

interface FakeCsvPort extends CsvFilePort {
  files: Record<string, Uint8Array>
  written: string[]
  shared: string[]
}

function fakePort(files: Record<string, Uint8Array> = {}): FakeCsvPort {
  const port: FakeCsvPort = {
    files,
    written: [],
    shared: [],
    async listCsvFiles() {
      return Object.keys(files)
    },
    async readBytes(fileName) {
      const bytes = files[fileName]
      if (!bytes) throw new Error(`File not found: ${fileName}`)
      return bytes
    },
    async writeCsv(fileName, bytes) {
      files[fileName] = bytes
      port.written.push(fileName)
      return `file://cache/${fileName}`
    },
    async share(uri, fileName) {
      port.shared.push(`${fileName} -> ${uri}`)
    },
  }
  return port
}

/** 档案是外键目标：商品挂 profile id 前必须先有行（同 pack.test.ts 口径）。 */
async function seedProfiles(db: MobileDb): Promise<void> {
  const now = '2026-01-01T00:00:00.000Z'
  await db.run(
    'INSERT OR REPLACE INTO manufacturer_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ['mp_1', 'Producent sp. z o.o.', now, now],
  )
  await db.run(
    'INSERT OR REPLACE INTO responsible_person_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ['rp_1', 'Osoba odpowiedzialna', now, now],
  )
}

/** 建一个能过导出硬门的 ready 商品（可指定人工 EXTERNAL_ID）。 */
async function seedReadyProduct(
  db: MobileDb,
  deviceId: string,
  options: { name?: string; sygnatura?: string } = {},
): Promise<string> {
  await seedProfiles(db)
  const created = await createProduct(db, {
    deviceId,
    input: { name: options.name ?? 'Rower miejski', sygnatura: options.sygnatura },
  })
  await db.run(
    `UPDATE products
     SET gtin = '5901234123457', price_minor = 2599, category_id = NULL, category_path = 'Sport > Rowery',
         safety_info = 'Instrukcja obsługi w opakowaniu.', safety_info_confirmed = 1,
         manufacturer_profile_id = 'mp_1', responsible_person_profile_id = 'rp_1',
         product_status = 'ready'
     WHERE product_id = ?`,
    [created.productId],
  )
  return created.productId
}

describe('T246 导出评估：仅 ready + 同批 EXTERNAL_ID 重复阻断', () => {
  it('draft 商品被 STATUS_TRANSITION_INVALID 阻断，can_export=false', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      const readyId = await seedReadyProduct(db, deviceId)
      const draft = await createProduct(db, { deviceId, input: { name: 'Draft only' } })

      const preview = await previewExport(db, [readyId, draft.productId])
      expect(preview.selected_count).toBe(2)
      expect(preview.can_export).toBe(false)
      expect(preview.blocked).toHaveLength(1)
      expect(preview.blocked[0]?.sygnatura).toBe(draft.sygnatura)
      expect(preview.blocked[0]?.issues.map((issue) => issue.code)).toContain('STATUS_TRANSITION_INVALID')
      expect(preview.rows.find((row) => row.product_id === readyId)?.blocked).toBe(false)
    } finally {
      close()
    }
  })

  it('同一次导出内 EXTERNAL_ID 重复的阻断由导入侧覆盖（表级 UNIQUE 约束使库内不可能重复）', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      await seedReadyProduct(db, deviceId, { sygnatura: 'DUP' })
      const second = await createProduct(db, { deviceId, input: { name: 'Rower drugi' } })
      // products.sygnatura 为 UNIQUE，UPDATE 造重复必然被约束拒绝——这正是导出口径下不可能有重复的原因
      await expect(
        db.run('UPDATE products SET sygnatura = ? WHERE product_id = ?', ['DUP', second.productId]),
      ).rejects.toThrow(/UNIQUE/)
    } finally {
      close()
    }
  })
})

describe('T247 导出序列化：BOM + CRLF + 固定列序 + 价格两位小数 + 引号转义', () => {
  it('CSV 头部与转义符合桌面同口径', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      const productId = await seedReadyProduct(db, deviceId, { sygnatura: 'A1' })
      await db.run('UPDATE products SET name = ? WHERE product_id = ?', ['Rower, "miejski"', productId])

      const evaluation = await evaluateExport(db, [productId])
      const csv = serializeExportCsv(evaluation)
      expect(csv.startsWith('﻿')).toBe(true)
      expect(csv.endsWith('\r\n')).toBe(true)
      expect(csv.replace(/^\uFEFF/, '').split('\r\n')[0]).toBe('GTIN,EXTERNAL_ID,NAME,STOCK,PRICE,MPN,DESCRIPTION,CATEGORY,BRAND')
      expect(csv).toContain('"Rower, ""miejski"""')
      expect(csv).toContain('25.99')
    } finally {
      close()
    }
  })

  it('runExport 写缓存目录并回传文件名；空选择与缺失商品拒绝且不写文件', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      const productId = await seedReadyProduct(db, deviceId)
      const port = fakePort()

      const result = await runExport(db, [productId], port)
      expect(result.exportedCount).toBe(1)
      expect(result.fileName).toMatch(/^allegro_export_\d{8}_\d{4}\.csv$/)
      expect(result.uri).toContain(result.fileName)
      expect(port.written).toEqual([result.fileName])
      // ignoreBOM：默认 TextDecoder 会吞掉前导 BOM，须显式保留再断言
      expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(port.files[result.fileName]).startsWith('﻿')).toBe(true)

      await expect(runExport(db, [], port)).rejects.toThrow('请先选择要导出的商品')
      await expect(previewExport(db, ['prod_missing'])).rejects.toThrow('商品不存在：prod_missing')
      expect(port.written).toHaveLength(1)
    } finally {
      close()
    }
  })

  it('文件名与时段补零一致', () => {
    expect(exportFileName(new Date(2026, 0, 5, 9, 7))).toBe('allegro_export_20260105_0907.csv')
  })
})

describe('T248 映射 CRUD：非法目标阻止落库', () => {
  const base = {
    encoding: 'utf-8' as const,
    delimiter: ',' as const,
    headerSignature: ['EXTERNAL_ID', 'NAME'],
  }

  it('空名称与非法目标被拒；保存→更新→删除全链路', async () => {
    const { db, close } = await createReadyDb()
    try {
      await expect(
        saveMapping(db, { ...base, name: '  ', fieldMap: { EXTERNAL_ID: 'sygnatura' } }),
      ).rejects.toThrow('映射名称不能为空')

      await expect(
        saveMapping(db, {
          ...base,
          name: '坏映射',
          fieldMap: { EXTERNAL_ID: 'bogus_target' },
        }),
      ).rejects.toThrow('字段映射目标非法')

      const saved = await saveMapping(db, {
        ...base,
        name: '默认映射',
        fieldMap: { EXTERNAL_ID: 'sygnatura', NAME: 'name' },
      })
      expect(saved.mapping_id.startsWith('map_')).toBe(true)
      expect(await listMappings(db)).toHaveLength(1)

      const updated = await saveMapping(db, {
        ...base,
        mappingId: saved.mapping_id,
        name: '改名映射',
        fieldMap: { EXTERNAL_ID: 'sygnatura', NAME: 'name' },
      })
      expect(updated.name).toBe('改名映射')
      expect(await listMappings(db)).toHaveLength(1)

      await expect(
        saveMapping(db, {
          ...base,
          mappingId: 'map_missing',
          name: '不存在',
          fieldMap: { EXTERNAL_ID: 'sygnatura' },
        }),
      ).rejects.toThrow('映射不存在：map_missing')

      await deleteMapping(db, saved.mapping_id)
      expect(await listMappings(db)).toHaveLength(0)
    } finally {
      close()
    }
  })
})

describe('T249 导入解析：编码/分隔符/必填映射/行级判定', () => {
  const HEADER = 'EXTERNAL_ID,NAME,GTIN,BRAND,PRICE,STOCK,CATEGORY'

  it('guessFieldMap 命中官方列、忽略图片/设置列、其余落类目参数', () => {
    const map = guessFieldMap([
      'GTIN', 'EXTERNAL_ID', 'NAME', 'STOCK', 'PRICE', 'MPN', 'DESCRIPTION', 'CATEGORY', 'BRAND',
      'IMAGE1', 'AI_COCREATED', 'ROZMIAR',
    ])
    expect(map).toMatchObject({
      GTIN: 'gtin',
      EXTERNAL_ID: 'sygnatura',
      NAME: 'name',
      STOCK: 'stock',
      PRICE: 'price',
      MPN: 'manufacturer_code',
      DESCRIPTION: 'description',
      CATEGORY: 'category_path',
      BRAND: 'brand',
      IMAGE1: '__ignore__',
      AI_COCREATED: '__ignore__',
      ROZMIAR: 'category_params.ROZMIAR',
    })
  })

  it('inspectCsv 识别 BOM 与分号分隔；非 UTF-8 报 CSV_ENCODING_UNSUPPORTED', async () => {
    const { db, close } = await createReadyDb()
    try {
      const port = fakePort({
        'semi.csv': utf8('﻿EXTERNAL_ID;NAME;GTIN;BRAND;PRICE;STOCK\nA1;Rower X;5901234123457;Fabryka;1234,56;5\n'),
        'bad.csv': new Uint8Array([0xc3, 0x28, 0x41, 0x42]),
      })
      const info = await inspectCsv(db, port, { fileName: 'semi.csv' })
      expect(info.delimiter).toBe(';')
      expect(info.headers).toHaveLength(6)
      expect(info.total_rows).toBe(1)
      expect(info.sample_rows[0]?.[0]).toBe('A1')

      await expect(inspectCsv(db, port, { fileName: 'bad.csv' })).rejects.toThrow('CSV 编码不受支持')
      await expect(inspectCsv(db, port, { fileName: 'missing.csv' })).rejects.toThrow('无法读取 CSV 文件：missing.csv')
    } finally {
      close()
    }
  })

  it('缺少必填列映射被拒；行级判定 conflict/duplicate/error 与库存空 warning', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      const old = await createProduct(db, { deviceId, input: { name: 'Stary', sygnatura: 'OLD1' } })
      await db.run('UPDATE products SET deleted_at = ? WHERE product_id = ?', ['2026-01-02T00:00:00.000Z', old.productId])

      const csv = [
        HEADER,
        'OLD1,Stary,5901234123457,Fabryka,10,1,Sport',
        'A1,Rower A,5901234123457,Fabryka,1234,5,Sport > Rowery',
        'A1,Rower B,5901234123457,Fabryka,10,,Sport',
        'A2,Rower C,5901234123457,Fabryka,9.5,,Sport',
        'A3,Rower D,5901234123457,Fabryka,,2,Sport',
      ].join('\n')
      const port = fakePort({ 'in.csv': utf8(csv) })
      const fieldMap = guessFieldMap(HEADER.split(','))

      await expect(
        previewImport(db, port, { fileName: 'in.csv', fieldMap: { ...fieldMap, BRAND: '__ignore__' } }),
      ).rejects.toThrow('缺少必填列映射：brand')

      const preview = await previewImport(db, port, { fileName: 'in.csv', fieldMap })
      expect(preview.total).toBe(5)
      expect(preview.conflict_count).toBe(1)
      expect(preview.duplicate_count).toBe(1)
      expect(preview.error_count).toBe(1)
      expect(preview.preview_rows[0]?.status).toBe('conflict')
      expect(preview.preview_rows[0]?.issues.map((issue) => issue.message)).toContain(
        '该 EXTERNAL_ID 已存在且已删除，导入不复活、不覆盖',
      )
      expect(preview.preview_rows[1]?.status).toBe('ok')
      expect(preview.preview_rows[1]?.sygnatura).toBe('A1')
      expect(preview.preview_rows[2]?.status).toBe('duplicate')
      expect(preview.preview_rows[3]?.issues.map((issue) => issue.code)).toContain('REQUIRED_MISSING')
      expect(preview.preview_rows[3]?.status).toBe('ok')
      expect(preview.preview_rows[4]?.issues.map((issue) => issue.code)).toContain('PRICE_INVALID')
    } finally {
      close()
    }
  })
})

describe('T250 应用导入：保留外部 EXTERNAL_ID、错误行出明细', () => {
  const HEADER = 'EXTERNAL_ID,NAME,GTIN,BRAND,PRICE,STOCK,CATEGORY'

  it('两行成功一行失败：落库价格/品牌正确，错误清单可出报表', async () => {
    const { db, close } = await createReadyDb()
    try {
      const deviceId = (await getIdentity(db)).device_id
      const csv = [
        HEADER,
        'B1,Nowy 1,5901234123457,Fabryka,19.99,3,Sport > Rowery',
        'B2,Nowy 2,5901234123458,Fabryka,20,0,Sport > Rowery',
        'B3,无价,5901234123459,Fabryka,,1,Sport',
      ].join('\n')
      const port = fakePort({ 'in.csv': utf8(csv) })
      const fieldMap = guessFieldMap(HEADER.split(','))

      const result = await commitImport(
        db,
        port,
        { fileName: 'in.csv', fieldMap, applyTemplateId: null },
        deviceId,
      )
      expect(result.created).toBe(2)
      expect(result.failed).toBe(1)
      expect(result.errors[0]).toMatchObject({ row: 4, code: 'PRICE_INVALID', field: 'price' })

      const rows = await db.query(
        'SELECT sygnatura, price_minor, brand, sygnatura_manual_override FROM products WHERE sygnatura IN (?, ?) ORDER BY sygnatura',
        ['B1', 'B2'],
      )
      expect(rows).toHaveLength(2)
      expect(rows[0]).toMatchObject({ sygnatura: 'B1', price_minor: 1999, brand: 'Fabryka', sygnatura_manual_override: 1 })
      expect(Number(rows[1]?.price_minor)).toBe(2000)

      const report = buildImportErrorReportCsv(result.errors)
      expect(report).toContain('PRICE_INVALID')
    } finally {
      close()
    }
  })
})
