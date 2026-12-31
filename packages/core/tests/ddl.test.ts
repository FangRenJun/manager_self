import { readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { ALL_TABLE_NAMES } from '../src/db'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCHEMA_SQL = readFileSync(path.resolve(HERE, '../src/db/schema.sql'), 'utf8')
const MIGRATION_SQL = readFileSync(path.resolve(HERE, '../src/db/migrations/0001_init.sql'), 'utf8')
const MIGRATION_0002_SQL = readFileSync(
  path.resolve(HERE, '../src/db/migrations/0002_listing_settings.sql'),
  'utf8',
)
const NOW = '2026-01-01T00:00:00.000Z'

function createDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(SCHEMA_SQL)
  return db
}

interface ProductRow {
  product_id: string
  sygnatura: string
  name: string
  category_id: string
  product_status?: string
  price_minor?: number | null
  category_params?: string
}

function insertProduct(db: DatabaseSync, overrides: Partial<ProductRow> = {}): void {
  const row: ProductRow = {
    product_id: '01HX0000000000000000000001',
    sygnatura: 'A-000001',
    name: 'Zabawka',
    category_id: '259497',
    product_status: 'draft',
    price_minor: null,
    category_params: '{}',
    ...overrides,
  }
  db.prepare(
    `INSERT INTO products (product_id, sygnatura, name, category_id, product_status, price_minor, category_params, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.product_id,
    row.sygnatura,
    row.name,
    row.category_id,
    row.product_status ?? 'draft',
    row.price_minor ?? null,
    row.category_params ?? '{}',
    NOW,
    NOW,
  )
}

function insertAsset(
  db: DatabaseSync,
  row: {
    asset_id: string
    file_path?: string | null
    url?: string | null
    sort_order?: number
    is_thumbnail?: number
  },
): void {
  db.prepare(
    `INSERT INTO assets (asset_id, product_id, file_path, url, checksum, size, sort_order, is_thumbnail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.asset_id,
    '01HX0000000000000000000001',
    row.file_path ?? null,
    row.url === undefined ? 'https://example.com/a.png' : row.url,
    null,
    null,
    row.sort_order ?? 0,
    row.is_thumbnail ?? 1,
    NOW,
  )
}

describe('T55/T81 DDL bootstrap', () => {
  it('creates every Phase 1 table in two independent databases', () => {
    for (const _ of [1, 2]) {
      const db = createDb()
      const rows = db
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`)
        .all() as Array<{ name: string }>
      const names = rows.map((row) => row.name).sort()
      expect(names).toEqual([...ALL_TABLE_NAMES].sort())
      db.close()
    }
  })

  it('enables foreign keys', () => {
    const db = createDb()
    const row = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }
    expect(row.foreign_keys).toBe(1)
    db.close()
  })

  it('keeps schema.sql column-compatible with 0001_init + 0002 migrations', () => {
    const fresh = createDb()
    const migrated = new DatabaseSync(':memory:')
    migrated.exec(MIGRATION_SQL)
    migrated.exec(MIGRATION_0002_SQL)

    const columnsOf = (db: DatabaseSync, table: string): string[] =>
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>)
        .map((row) => row.name)
        .sort()

    for (const table of ALL_TABLE_NAMES) {
      expect(columnsOf(migrated, table)).toEqual(columnsOf(fresh, table))
    }
    expect(columnsOf(fresh, 'products')).toContain('listing_settings')
    migrated.close()
    fresh.close()
  })
})

describe('T56 products constraints', () => {
  it('rejects duplicate sygnatura, long name and invalid enum values', () => {
    const db = createDb()
    insertProduct(db)
    expect(() => insertProduct(db, { product_id: '01HX0000000000000000000002' })).toThrow()
    expect(() =>
      insertProduct(db, {
        product_id: '01HX0000000000000000000003',
        sygnatura: 'A-000003',
        name: 'x'.repeat(76),
      }),
    ).toThrow()
    expect(() =>
      insertProduct(db, {
        product_id: '01HX0000000000000000000004',
        sygnatura: 'A-000004',
        product_status: 'invalid',
      }),
    ).toThrow()
    db.close()
  })

  it('rejects invalid JSON, zero price_minor and bad entity_type', () => {
    const db = createDb()
    expect(() =>
      insertProduct(db, { product_id: '01HX0000000000000000000005', category_params: 'not json' }),
    ).toThrow()
    expect(() =>
      insertProduct(db, { product_id: '01HX0000000000000000000006', price_minor: 0 }),
    ).toThrow()
    expect(() =>
      db
        .prepare(
          `INSERT INTO change_logs (change_id, device_id, entity_type, entity_id, field, action, source, changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('c1', 'desktop', 'customer', 'e1', 'name', 'create', 'desktop', NOW),
    ).toThrow()
    db.close()
  })

  it('allows source=remote in change_logs', () => {
    const db = createDb()
    expect(() =>
      db
        .prepare(
          `INSERT INTO change_logs (change_id, device_id, entity_type, entity_id, field, action, old_value, new_value, source, changed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('c1', 'desktop', 'product', 'p1', '__entity__', 'create', null, '{"sygnatura":"A-1"}', 'remote', NOW),
    ).not.toThrow()
    db.close()
  })
})

describe('T58/T59 assets constraints', () => {
  it('enforces source, sort_order uniqueness and single active thumbnail', () => {
    const db = createDb()
    insertProduct(db)
    insertAsset(db, { asset_id: 'a1' })

    expect(() => insertAsset(db, { asset_id: 'a2', sort_order: 0, is_thumbnail: 0 })).toThrow()
    expect(() => insertAsset(db, { asset_id: 'a3', sort_order: 1, is_thumbnail: 1 })).toThrow()
    expect(() => insertAsset(db, { asset_id: 'a4', sort_order: 2, is_thumbnail: 0, url: null })).toThrow()

    db.prepare('UPDATE assets SET deleted_at = ? WHERE asset_id = ?').run(NOW, 'a1')
    expect(() => insertAsset(db, { asset_id: 'a5', sort_order: 2, is_thumbnail: 1 })).not.toThrow()
    db.close()
  })
})

describe('T60/T63 counters and sync', () => {
  it('enforces counter scope consistency and digits range', () => {
    const db = createDb()
    const insert = (row: {
      template_id: string
      scope: string
      scope_ref_id: string
      digits: number
    }) =>
      db
        .prepare(
          `INSERT INTO code_counters (template_id, scope, scope_ref_id, prefix, current_seq, digits, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(row.template_id, row.scope, row.scope_ref_id, '', 0, row.digits, NOW)

    const base = { template_id: '', scope: 'global', scope_ref_id: '', digits: 6 }
    insert(base)
    expect(() => insert({ ...base, scope_ref_id: 'x' })).toThrow()
    expect(() => insert({ ...base, template_id: 't1', scope: 'template', scope_ref_id: 't2' })).toThrow()
    expect(() => insert({ ...base, scope: 'manufacturer', scope_ref_id: 'p1', digits: 0 })).toThrow()
    expect(() => insert({ ...base, scope: 'manufacturer', scope_ref_id: 'p2', digits: 11 })).toThrow()
    expect(() => insert({ ...base, scope: 'manufacturer', scope_ref_id: 'p3', digits: 6 })).not.toThrow()
    db.close()
  })

  it('cascades change_log_peer_state when the change log is deleted', () => {
    const db = createDb()
    db.prepare('INSERT INTO sync_state (peer_device_id, peer_name, updated_at) VALUES (?, ?, ?)').run(
      'mobile',
      'Telefon',
      NOW,
    )
    db.prepare(
      `INSERT INTO change_logs (change_id, device_id, entity_type, entity_id, field, action, source, changed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('c1', 'desktop', 'product', 'p1', 'name', 'update', 'desktop', NOW)
    db.prepare(
      `INSERT INTO change_log_peer_state (change_id, peer_device_id, synced, updated_at)
       VALUES (?, ?, ?, ?)`,
    ).run('c1', 'mobile', 0, NOW)
    db.prepare('DELETE FROM change_logs WHERE change_id = ?').run('c1')
    const count = db.prepare('SELECT COUNT(*) AS n FROM change_log_peer_state').get() as { n: number }
    expect(count.n).toBe(0)
    db.close()
  })
})

describe('T64/T65 conflicts and snapshots', () => {
  it('allows only one unresolved conflict per key', () => {
    const db = createDb()
    const insert = (row: {
      conflict_id: string
      status: string
      resolution: string | null
      resolved_at: string | null
    }) =>
      db
        .prepare(
          `INSERT INTO conflict_logs (conflict_id, entity_type, entity_id, field, local_device_id, remote_device_id, status, resolution, resolved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          row.conflict_id,
          'product',
          'p1',
          'name',
          'desktop',
          'mobile',
          row.status,
          row.resolution,
          row.resolved_at,
          NOW,
          NOW,
        )

    const base = { conflict_id: 'cf1', status: 'unresolved', resolution: null, resolved_at: null }
    insert(base)
    expect(() => insert({ ...base, conflict_id: 'cf2' })).toThrow()
    expect(() =>
      insert({
        ...base,
        conflict_id: 'cf3',
        status: 'resolved',
        resolution: 'keep_local',
        resolved_at: NOW,
      }),
    ).not.toThrow()
    expect(() =>
      insert({ ...base, conflict_id: 'cf4', status: 'resolved', resolution: null, resolved_at: NOW }),
    ).toThrow()
    db.close()
  })

  it('deduplicates entity_field_snapshots by primary key', () => {
    const db = createDb()
    const insert = () =>
      db
        .prepare(
          `INSERT INTO entity_field_snapshots (entity_type, entity_id, field, peer_device_id, base_value, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('product', 'p1', 'name', 'mobile', 'a', NOW)
    insert()
    expect(() => insert()).toThrow()
    db.close()
  })
})

describe('T61 export jobs', () => {
  it('requires finished_at for succeeded jobs', () => {
    const db = createDb()
    const insert = (jobId: string, status: string, finishedAt: string | null) =>
      db
        .prepare(
          `INSERT INTO export_jobs (job_id, file_name, status, created_at, finished_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(jobId, 'out.csv', status, NOW, finishedAt)

    insert('j1', 'queued', null)
    expect(() => insert('j2', 'succeeded', null)).toThrow()
    insert('j3', 'succeeded', NOW)
    db.close()
  })
})
