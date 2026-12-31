import type { DatabaseSync } from 'node:sqlite'

import { validateFieldMap } from '@allegro/core/csv'
import type { CsvDelimiter, CsvEncoding } from '@allegro/core/csv'

import { ServiceError } from './errors'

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

interface MappingRow {
  mapping_id: string
  name: string
  encoding: string
  delimiter: string
  header_signature: string
  field_map: string
  created_at: string
  updated_at: string
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export function mapMappingRow(row: MappingRow): ImportMappingRecord {
  return {
    mapping_id: row.mapping_id,
    name: row.name,
    encoding: row.encoding === 'utf-8-bom' ? 'utf-8-bom' : 'utf-8',
    delimiter: row.delimiter === ';' ? ';' : ',',
    header_signature: parseJson<string[]>(row.header_signature, []),
    field_map: parseJson<Record<string, string>>(row.field_map, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

export function listMappings(db: DatabaseSync): ImportMappingRecord[] {
  const rows = db
    .prepare('SELECT * FROM import_mappings ORDER BY updated_at DESC')
    .all() as unknown as MappingRow[]
  return rows.map(mapMappingRow)
}

/** 保存映射：字段目标非法时报 `CSV_MAPPING_INVALID` 并阻止落库。 */
export function saveMapping(db: DatabaseSync, input: MappingInput): ImportMappingRecord {
  const name = input.name.trim()
  if (name.length === 0) throw new ServiceError('INPUT_INVALID', '映射名称不能为空')

  const validated = validateFieldMap(input.fieldMap)
  if (!validated.ok) throw new ServiceError('CSV_MAPPING_INVALID', '字段映射目标非法', validated.issues)

  const now = new Date().toISOString()
  const signature = JSON.stringify(input.headerSignature)
  const fieldMap = JSON.stringify(input.fieldMap)

  if (input.mappingId) {
    const existing = db
      .prepare('SELECT mapping_id FROM import_mappings WHERE mapping_id = ?')
      .get(input.mappingId)
    if (!existing) throw new ServiceError('REQUIRED_MISSING', `映射不存在：${input.mappingId}`)
    db.prepare(
      `UPDATE import_mappings SET name = ?, encoding = ?, delimiter = ?, header_signature = ?, field_map = ?, updated_at = ?
       WHERE mapping_id = ?`,
    ).run(name, input.encoding, input.delimiter, signature, fieldMap, now, input.mappingId)
    const row = db.prepare('SELECT * FROM import_mappings WHERE mapping_id = ?').get(input.mappingId) as unknown as MappingRow
    return mapMappingRow(row)
  }

  const mappingId = `map_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  db.prepare(
    `INSERT INTO import_mappings (mapping_id, name, encoding, delimiter, header_signature, field_map, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(mappingId, name, input.encoding, input.delimiter, signature, fieldMap, now, now)
  const row = db.prepare('SELECT * FROM import_mappings WHERE mapping_id = ?').get(mappingId) as unknown as MappingRow
  return mapMappingRow(row)
}

export function deleteMapping(db: DatabaseSync, mappingId: string): void {
  db.prepare('DELETE FROM import_mappings WHERE mapping_id = ?').run(mappingId)
}
