import { describe, expect, it } from 'vitest'

import type { ConflictLog } from '../src/types'
import {
  applyResolutions,
  assertSyncCompletable,
  dedupeConflicts,
  conflictsBlockSync,
  mergeField,
  resolveConflict,
} from '../src/merge'

const LOCAL = { device_id: 'dev-a', seq: 3, changed_at: '2026-01-01T00:00:00.000Z', source: 'desktop' as const }
const REMOTE = { device_id: 'dev-b', seq: 7, changed_at: '2026-01-02T00:00:00.000Z', source: 'mobile' as const }

function field(input: {
  base: unknown
  local: unknown | null
  remote: unknown | null
  name?: string
}) {
  return mergeField({
    entity_type: 'product',
    entity_id: 'p1',
    field: input.name ?? 'name',
    base: input.base,
    local: input.local === null ? null : { ...LOCAL, value: input.local },
    remote: input.remote === null ? null : { ...REMOTE, value: input.remote },
  })
}

describe('T45 field merge', () => {
  it('takes local only / remote only / same value', () => {
    expect(field({ base: 'a', local: 'b', remote: null })).toEqual({
      kind: 'apply',
      value: 'b',
      reason: 'local_only',
    })
    expect(field({ base: 'a', local: null, remote: 'c' })).toEqual({
      kind: 'apply',
      value: 'c',
      reason: 'remote_only',
    })
    expect(field({ base: 'a', local: 'b', remote: 'b' })).toEqual({
      kind: 'apply',
      value: 'b',
      reason: 'same_value',
    })
  })

  it('uses base for three-way decisions and conflicts only on divergent edits', () => {
    expect(field({ base: 'a', local: 'b', remote: 'a' })).toEqual({
      kind: 'apply',
      value: 'b',
      reason: 'local_only',
    })
    expect(field({ base: 'a', local: 'a', remote: 'c' })).toEqual({
      kind: 'apply',
      value: 'c',
      reason: 'remote_only',
    })
    const outcome = field({ base: 'a', local: 'b', remote: 'c' })
    expect(outcome.kind).toBe('conflict')
    if (outcome.kind === 'conflict') {
      expect(outcome.conflict.field).toBe('name')
      expect(outcome.conflict.status).toBe('unresolved')
      expect(outcome.conflict.base_value).toBe('a')
      expect(outcome.conflict.local_value).toBe('b')
      expect(outcome.conflict.remote_value).toBe('c')
    }
  })

  it('compares price as price_minor and multi_enum as a set', () => {
    expect(field({ name: 'price', base: 10, local: 19.99, remote: 19.9900001 }).kind).toBe('apply')
    expect(
      field({ name: 'category_params.material', base: [], local: ['drewno', 'plastik'], remote: ['plastik', 'drewno'] }),
    ).toEqual({ kind: 'apply', value: ['drewno', 'plastik'], reason: 'same_value' })
  })

  it('normalizes null and empty string to a no-op', () => {
    expect(field({ base: null, local: '', remote: null })).toEqual({ kind: 'noop' })
  })
})

describe('T47/T48 conflict dedupe and blocking', () => {
  const outcome = field({ base: 'a', local: 'b', remote: 'c' })
  if (outcome.kind !== 'conflict') throw new Error('expected conflict')
  const conflict = outcome.conflict

  it('keeps one unresolved per key and preserves resolved history', () => {
    const resolved: ConflictLog = resolveConflict(conflict, { resolution: 'keep_local' })
    expect(dedupeConflicts([conflict, { ...conflict, conflict_id: 'c2' }, resolved])).toHaveLength(2)
    expect(conflictsBlockSync([conflict])).toBe(true)
    expect(conflictsBlockSync([resolved])).toBe(false)
  })

  it('returns SYNC_BLOCKED_BY_CONFLICT for unresolved conflicts', () => {
    const result = assertSyncCompletable([conflict])
    expect(result.ok).toBe(false)
    expect(result.issues.map((issue) => issue.code)).toEqual(['SYNC_BLOCKED_BY_CONFLICT'])
    expect(assertSyncCompletable([]).ok).toBe(true)
  })
})

describe('T49 resolution application', () => {
  const outcome = field({ base: 'a', local: 'b', remote: 'c' })
  if (outcome.kind !== 'conflict') throw new Error('expected conflict')
  const conflict = outcome.conflict

  it('applies keep_local / keep_remote / manual', () => {
    for (const [resolution, expected] of [
      ['keep_local', 'b'],
      ['keep_remote', 'c'],
    ] as const) {
      const resolved = resolveConflict(conflict, { resolution })
      const applied = applyResolutions({ name: 'a' }, [resolved])
      expect(applied.entity.name).toBe(expected)
      expect(applied.patches).toHaveLength(1)
      expect(applied.pending).toHaveLength(0)
    }

    const manual = resolveConflict(conflict, { resolution: 'manual', manual_value: 'z' })
    expect(applyResolutions({ name: 'a' }, [manual]).entity.name).toBe('z')
  })

  it('is idempotent and exposes pending conflicts', () => {
    const resolved = resolveConflict(conflict, { resolution: 'keep_local' })
    const first = applyResolutions({ name: 'a' }, [resolved])
    const second = applyResolutions(first.entity, [resolved])
    expect(second.patches).toEqual([])
    expect(applyResolutions({ name: 'a' }, [conflict]).pending).toHaveLength(1)
  })

  it('requires manual_value for manual resolution', () => {
    expect(() => resolveConflict(conflict, { resolution: 'manual' })).toThrow()
  })
})
