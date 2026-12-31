import { describe, expect, it } from 'vitest'

import type { ChangeLog, FieldPatch } from '../src/types'
import {
  buildEntityCreateLog,
  filterPushableLogs,
  mergeEntity,
} from '../src/merge'

function patch(field: string, base: unknown, value: unknown, device: string, seq: number): FieldPatch {
  return {
    entity_type: 'product',
    entity_id: 'p1',
    field,
    base_value: base,
    new_value: value,
    device_id: device,
    seq,
    source: 'desktop',
    changed_at: '2026-01-01T00:00:00.000Z',
  }
}

describe('T46 entity merge', () => {
  it('merges disjoint field changes and reports their origin', () => {
    const result = mergeEntity({
      entity_type: 'product',
      entity_id: 'p1',
      base: { name: 'A', stock: 1 },
      localChanges: [patch('name', 'A', 'B', 'dev-a', 1)],
      remoteChanges: [patch('stock', 1, 5, 'dev-b', 2)],
      localDeviceId: 'dev-a',
      remoteDeviceId: 'dev-b',
    })
    expect(result.merged).toEqual({ name: 'B', stock: 5 })
    expect(result.applied).toEqual([
      { field: 'name', value: 'B', from: 'local' },
      { field: 'stock', value: 5, from: 'remote' },
    ])
    expect(result.conflicts).toEqual([])
    expect(result.blocked).toBe(false)
  })

  it('reports a field conflict when both sides change the same field differently', () => {
    const result = mergeEntity({
      entity_type: 'product',
      entity_id: 'p1',
      base: { name: 'A' },
      localChanges: [patch('name', 'A', 'B', 'dev-a', 1)],
      remoteChanges: [patch('name', 'A', 'C', 'dev-b', 2)],
      localDeviceId: 'dev-a',
      remoteDeviceId: 'dev-b',
    })
    expect(result.conflicts).toHaveLength(1)
    expect(result.conflicts[0]?.field).toBe('name')
    expect(result.blocked).toBe(true)
  })

  it('treats deleted_at as a field but escalates delete vs other-field update to __entity__', () => {
    const deleted = mergeEntity({
      entity_type: 'product',
      entity_id: 'p1',
      base: { name: 'A', deleted_at: null },
      localChanges: [patch('deleted_at', null, '2026-01-03T00:00:00.000Z', 'dev-a', 1)],
      remoteChanges: [patch('name', 'A', 'C', 'dev-b', 2)],
      localDeviceId: 'dev-a',
      remoteDeviceId: 'dev-b',
    })
    expect(deleted.merged.deleted_at).toBe('2026-01-03T00:00:00.000Z')
    expect(deleted.conflicts.map((conflict) => conflict.field)).toContain('__entity__')
    expect(deleted.blocked).toBe(true)

    const bothDeleted = mergeEntity({
      entity_type: 'product',
      entity_id: 'p1',
      base: { deleted_at: null },
      localChanges: [patch('deleted_at', null, '2026-01-03T00:00:00.000Z', 'dev-a', 1)],
      remoteChanges: [patch('deleted_at', null, '2026-01-04T00:00:00.000Z', 'dev-b', 2)],
      localDeviceId: 'dev-a',
      remoteDeviceId: 'dev-b',
    })
    expect(bothDeleted.conflicts.map((conflict) => conflict.field)).toEqual(['deleted_at'])
  })

  it('returns the base when nothing changed', () => {
    const result = mergeEntity({
      entity_type: 'product',
      entity_id: 'p1',
      base: { name: 'A' },
      localChanges: [],
      remoteChanges: [],
      localDeviceId: 'dev-a',
      remoteDeviceId: 'dev-b',
    })
    expect(result.merged).toEqual({ name: 'A' })
    expect(result.applied).toEqual([])
  })
})

describe('T75/T76 logging contract', () => {
  it('builds the entity-level create log payload', () => {
    const log = buildEntityCreateLog({
      entity_type: 'product',
      entity_id: 'p1',
      sygnatura: 'A-000001',
      device_id: 'dev-a',
      seq: 1,
      source: 'desktop',
      changed_at: '2026-01-01T00:00:00.000Z',
    })
    expect(log).toMatchObject({
      field: '__entity__',
      action: 'create',
      old_value: null,
      new_value: { sygnatura: 'A-000001' },
    })
  })

  it('excludes source=remote from pushable logs', () => {
    const logs: ChangeLog[] = [
      buildEntityCreateLog({ entity_type: 'product', entity_id: 'p1', sygnatura: 'A-1', device_id: 'dev-a', seq: 1, source: 'desktop', changed_at: '' }),
      buildEntityCreateLog({ entity_type: 'product', entity_id: 'p2', sygnatura: 'A-2', device_id: 'dev-a', seq: 2, source: 'remote', changed_at: '' }),
    ]
    expect(filterPushableLogs(logs).map((log) => log.entity_id)).toEqual(['p1'])
  })
})
