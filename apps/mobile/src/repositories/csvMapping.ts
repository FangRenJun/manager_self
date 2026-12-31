import { validateFieldMap } from '@allegro/core/web'
import type { CsvDelimiter, CsvEncoding, ValidationIssue } from '@allegro/core/web'

import { ulid } from '../db/ids'
import type { MobileDb } from '../db/sqlite'

/** 映射记录操作错误（桌面 `mappingService` 同口径）。 */
export class MappingOpError extends Error {
  readonly code: string
  readonly issues: ValidationIssue[]

  constructor(code: string, message: string, issues: ValidationIssue[] = []) {
    super(message)
    this.name = 'MappingOpError'
    this.code = code
    this.issues = issues
  }
}

export interface ImportMappingRecord {
  mapping_id: string
  name: string
  encoding: CsvEncoding
  delimiter: CsvDelimiter
  header_signature: string[]
  field_map: Record<string, string>
  created_at: string
  updated_at: string
}

export interface MappingInput {
  mappingId?: string | null
  name: string
  encoding: CsvEncoding
  delimiter: CsvDelimiter
  headerSignature: string[]
  fieldMap: Record<string, string>
}

function parseJson<T>(value: unknown, fallback: T): T {
  try {
    return JSON.parse(String(value)) as T
  } catch {
    return fallback
  }
}

export function mapMappingRow(row: Record<string, unknown>): ImportMappingRecord {
  return {
    mapping_id: String(row.mapping_id),
    name: String(row.name),
    encoding: row.encoding === 'utf-8-bom' ? 'utf-8-bom' : 'utf-8',
    delimiter: row.delimiter === ';' ? ';' : ',',
    header_signature: parseJson<string[]>(row.header_signature, []),
    field_map: parseJson<Record<string, string>>(row.field_map, {}),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }
}

export async function listMappings(db: MobileDb): Promise<ImportMappingRecord[]> {
  const rows = await db.query('SELECT * FROM import_mappings ORDER BY updated_at DESC')
  return rows.map(mapMappingRow)
}

/** 保存映射：字段目标非法时报 `CSV_MAPPING_INVALID` 并阻止落库。 */
export async function saveMapping(
  db: MobileDb,
  input: MappingInput,
  now = new Date().toISOString(),
): Promise<ImportMappingRecord> {
  const name = input.name.trim()
  if (name.length === 0) throw new MappingOpError('INPUT_INVALID', '映射名称不能为空')

  const validated = validateFieldMap(input.fieldMap)
  if (!validated.ok) throw new MappingOpError('CSV_MAPPING_INVALID', '字段映射目标非法', validated.issues)

  const signature = JSON.stringify(input.headerSignature)
  const fieldMap = JSON.stringify(input.fieldMap)

  if (input.mappingId) {
    const existing = await db.query('SELECT mapping_id FROM import_mappings WHERE mapping_id = ?', [input.mappingId])
    if (existing.length === 0) throw new MappingOpError('REQUIRED_MISSING', `映射不存在：${input.mappingId}`)
    await db.run(
      `UPDATE import_mappings SET name = ?, encoding = ?, delimiter = ?, header_signature = ?, field_map = ?, updated_at = ?
       WHERE mapping_id = ?`,
      [name, input.encoding, input.delimiter, signature, fieldMap, now, input.mappingId],
    )
    const rows = await db.query('SELECT * FROM import_mappings WHERE mapping_id = ?', [input.mappingId])
    return mapMappingRow(rows[0])
  }

  const mappingId = `map_${ulid().toLowerCase()}`
  await db.run(
    `INSERT INTO import_mappings (mapping_id, name, encoding, delimiter, header_signature, field_map, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [mappingId, name, input.encoding, input.delimiter, signature, fieldMap, now, now],
  )
  const rows = await db.query('SELECT * FROM import_mappings WHERE mapping_id = ?', [mappingId])
  return mapMappingRow(rows[0])
}

export async function deleteMapping(db: MobileDb, mappingId: string): Promise<void> {
  await db.run('DELETE FROM import_mappings WHERE mapping_id = ?', [mappingId])
}
