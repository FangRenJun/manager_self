import { describe, expect, it } from 'vitest'
import type { z } from 'zod'

import type { ProductCreateInput } from '../src/types'
import {
  allegroPackManifestSchema,
  assetInputSchema,
  assetSchema,
  changeLogSchema,
  codeCounterSchema,
  conflictLogSchema,
  defaultsSchema,
  exportJobSchema,
  fieldPoliciesSchema,
  gtinSchema,
  importMappingSchema,
  packAssetEntrySchema,
  productCreateInputSchema,
  syncStateSchema,
  templateMatchRulesSchema,
} from '../src/schemas'

const NOW = '2026-01-01T00:00:00.000Z'
const CHECKSUM = 'a'.repeat(64)

function messages(result: z.ZodSafeParseResult<unknown>): string {
  return result.success ? '' : result.error.issues.map((issue) => issue.message).join(' | ')
}

describe('T08/T09 gtin and primitives', () => {
  it('accepts 8/12/13/14 digit GTIN', () => {
    for (const length of [8, 12, 13, 14]) {
      expect(gtinSchema.safeParse('1'.repeat(length)).success).toBe(true)
    }
  })

  it('rejects wrong length or non digits', () => {
    expect(gtinSchema.safeParse('1'.repeat(7)).success).toBe(false)
    expect(gtinSchema.safeParse('1'.repeat(10)).success).toBe(false)
    expect(gtinSchema.safeParse('1234abcd').success).toBe(false)
  })
})

describe('T10 asset schema', () => {
  it('accepts URL-only asset and normalizes nullable checksum', () => {
    const parsed = assetInputSchema.safeParse({
      url: 'https://example.com/a.png',
      sort_order: 0,
      checksum: null,
      size: null,
    })
    expect(parsed.success).toBe(true)
  })

  it('rejects asset without file_path and url', () => {
    const result = assetInputSchema.safeParse({ sort_order: 0, file_path: '  ', url: null })
    expect(result.success).toBe(false)
    expect(messages(result)).toContain('ASSET_SOURCE_MISSING')
  })

  it('rejects non hex checksum and negative size', () => {
    expect(assetInputSchema.safeParse({ url: 'u', sort_order: 0, checksum: 'ABC' }).success).toBe(false)
    expect(assetInputSchema.safeParse({ url: 'u', sort_order: 0, size: -1 }).success).toBe(false)
  })

  it('accepts full asset row with deleted_at', () => {
    expect(
      assetSchema.safeParse({
        asset_id: '01HX0000000000000000000000',
        product_id: '01HX0000000000000000000001',
        file_path: null,
        url: 'https://example.com/a.png',
        checksum: CHECKSUM,
        size: 1024,
        sort_order: 0,
        is_thumbnail: true,
        is_ai_generated: false,
        needs_ai_watermark: false,
        deleted_at: NOW,
        created_at: NOW,
      }).success,
    ).toBe(true)
  })
})

describe('T11 conflict schema', () => {
  const base = {
    conflict_id: '01HX0000000000000000000002',
    entity_type: 'product' as const,
    entity_id: '01HX0000000000000000000001',
    field: 'name',
    base_value: 'a',
    local_value: 'b',
    remote_value: 'c',
    local_changed_at: NOW,
    remote_changed_at: NOW,
    local_device_id: 'desktop',
    remote_device_id: 'mobile',
    local_seq: 1,
    remote_seq: 2,
    created_at: NOW,
    updated_at: NOW,
  }

  it('accepts unresolved conflict with null resolution', () => {
    expect(
      conflictLogSchema.safeParse({
        ...base,
        status: 'unresolved',
        resolution: null,
        resolved_value: null,
        resolved_at: null,
      }).success,
    ).toBe(true)
  })

  it('rejects resolved conflict without resolution or resolved_at', () => {
    expect(
      conflictLogSchema.safeParse({
        ...base,
        status: 'resolved',
        resolution: null,
        resolved_value: 'b',
        resolved_at: null,
      }).success,
    ).toBe(false)
  })

  it('rejects manual resolution without resolved_value', () => {
    expect(
      conflictLogSchema.safeParse({
        ...base,
        status: 'resolved',
        resolution: 'manual',
        resolved_value: null,
        resolved_at: NOW,
      }).success,
    ).toBe(false)
  })

  it('rejects unresolved conflict carrying a resolution', () => {
    expect(
      conflictLogSchema.safeParse({
        ...base,
        status: 'unresolved',
        resolution: 'keep_local',
        resolved_value: null,
        resolved_at: null,
      }).success,
    ).toBe(false)
  })
})

describe('T12/T79 template schemas', () => {
  it('accepts the four documented match_rules keys', () => {
    expect(
      templateMatchRulesSchema.safeParse({
        category_ids: ['259497'],
        brand: ['bez marki'],
        sygnatura_prefixes: ['A-'],
        name_keywords: ['zabawka'],
      }).success,
    ).toBe(true)
  })

  it('rejects unknown match_rules keys', () => {
    expect(templateMatchRulesSchema.safeParse({ categories: ['259497'] }).success).toBe(false)
  })
})

describe('T13/T67 defaults schema', () => {
  it('accepts sygnatura_prefix and sygnatura_digits', () => {
    expect(defaultsSchema.safeParse({ sygnatura_prefix: 'A-', sygnatura_digits: 8, name: 'x' }).success).toBe(
      true,
    )
    expect(defaultsSchema.safeParse({ sygnatura_digits: 1 }).success).toBe(true)
    expect(defaultsSchema.safeParse({ sygnatura_digits: 10 }).success).toBe(true)
  })

  it('rejects forbidden defaults with TEMPLATE_FORBIDDEN_DEFAULT', () => {
    const result = defaultsSchema.safeParse({ price: 10 })
    expect(result.success).toBe(false)
    expect(messages(result)).toContain('TEMPLATE_FORBIDDEN_DEFAULT')
  })

  it('rejects unknown keys with TEMPLATE_UNKNOWN_FIELD', () => {
    const result = defaultsSchema.safeParse({ unknown_key: 1 })
    expect(result.success).toBe(false)
    expect(messages(result)).toContain('TEMPLATE_UNKNOWN_FIELD')
  })

  it('rejects invalid sygnatura_digits or prefix with TEMPLATE_DEFAULTS_INVALID', () => {
    for (const value of [0, 11, '6', 6.5]) {
      const result = defaultsSchema.safeParse({ sygnatura_digits: value })
      expect(result.success).toBe(false)
      expect(messages(result)).toContain('TEMPLATE_DEFAULTS_INVALID')
    }
    const prefixResult = defaultsSchema.safeParse({ sygnatura_prefix: 1 })
    expect(prefixResult.success).toBe(false)
    expect(messages(prefixResult)).toContain('TEMPLATE_DEFAULTS_INVALID')
  })
})

describe('T14 field_policies dual whitelist', () => {
  it('accepts documented combinations', () => {
    expect(
      fieldPoliciesSchema.safeParse({
        price: 'must_fill',
        gtin: 'empty',
        sygnatura: 'prefix_auto',
        safety_info: 'prefill',
        description: 'default_value',
        name: 'prefill',
      }).success,
    ).toBe(true)
  })

  it('accepts description: prefill because it hits neither whitelist', () => {
    expect(fieldPoliciesSchema.safeParse({ description: 'prefill' }).success).toBe(true)
  })

  it('rejects name: prefix_auto and stock: prefix_auto', () => {
    for (const policy of [{ name: 'prefix_auto' }, { stock: 'prefix_auto' }]) {
      const result = fieldPoliciesSchema.safeParse(policy)
      expect(result.success).toBe(false)
      expect(messages(result)).toContain('TEMPLATE_POLICY_NOT_ALLOWED')
    }
  })

  it('rejects price: prefill via field whitelist', () => {
    const result = fieldPoliciesSchema.safeParse({ price: 'prefill' })
    expect(result.success).toBe(false)
    expect(messages(result)).toContain('TEMPLATE_POLICY_NOT_ALLOWED')
  })

  it('rejects forbidden fields first', () => {
    const result = fieldPoliciesSchema.safeParse({ safety_info_confirmed: 'empty' })
    expect(result.success).toBe(false)
    expect(messages(result)).toContain('TEMPLATE_FORBIDDEN_FIELD')
  })
})

describe('T21 pack schemas', () => {
  const manifest = {
    format: 'allegro-pack',
    pack_version: 1,
    export_type: 'full',
    base_last_seq: 0,
    record_count: 3,
    includes_assets: true,
    created_at: NOW,
    device_id: 'desktop',
    app_version: '0.1.0',
    checksum_algorithm: 'sha256',
    checksum: CHECKSUM,
  }

  it('accepts a full manifest with bare hex checksum', () => {
    expect(allegroPackManifestSchema.safeParse(manifest).success).toBe(true)
  })

  it('rejects checksum with sha256: prefix', () => {
    expect(
      allegroPackManifestSchema.safeParse({ ...manifest, checksum: `sha256:${CHECKSUM}` }).success,
    ).toBe(false)
  })

  it('rejects unsupported pack_version and full pack with base_last_seq', () => {
    expect(allegroPackManifestSchema.safeParse({ ...manifest, pack_version: 2 }).success).toBe(false)
    expect(allegroPackManifestSchema.safeParse({ ...manifest, base_last_seq: 5 }).success).toBe(false)
  })

  it('validates pack asset entry', () => {
    expect(
      packAssetEntrySchema.safeParse({
        asset_id: '01HX0000000000000000000000',
        product_id: '01HX0000000000000000000001',
        url: null,
        checksum: null,
        size: null,
        sort_order: 0,
        is_thumbnail: true,
        is_ai_generated: false,
        needs_ai_watermark: false,
      }).success,
    ).toBe(true)
  })
})

describe('T22 export job schema', () => {
  const job = {
    job_id: '01HX0000000000000000000003',
    file_name: 'out.csv',
    file_path: '',
    template_id: null,
    template_version: null,
    selected_count: 0,
    warnings_count: 0,
    status: 'queued',
    error_message: null,
    validation_snapshot: null,
    created_at: NOW,
    finished_at: null,
  }

  it('accepts queued job and rejects succeeded without finished_at', () => {
    expect(exportJobSchema.safeParse(job).success).toBe(true)
    expect(exportJobSchema.safeParse({ ...job, status: 'succeeded' }).success).toBe(false)
  })

  it('rejects template_version below 1', () => {
    expect(exportJobSchema.safeParse({ ...job, template_version: 0 }).success).toBe(false)
  })
})

describe('T23 import mapping schema', () => {
  it('accepts supported encoding and delimiters', () => {
    expect(
      importMappingSchema.safeParse({
        mapping_id: '01HX0000000000000000000004',
        name: 'map',
        encoding: 'utf-8-bom',
        delimiter: ';',
        header_signature: ['name', 'price'],
        field_map: { name: 'name' },
        created_at: NOW,
        updated_at: NOW,
      }).success,
    ).toBe(true)
  })

  it('rejects unsupported delimiter and encoding', () => {
    expect(
      importMappingSchema.safeParse({
        mapping_id: '01HX0000000000000000000004',
        name: 'map',
        encoding: 'utf-8',
        delimiter: '|',
        header_signature: [],
        field_map: {},
        created_at: NOW,
        updated_at: NOW,
      }).success,
    ).toBe(false)
  })
})

describe('T24 counter schema', () => {
  it('accepts manufacturer scope and default digits', () => {
    expect(
      codeCounterSchema.safeParse({
        template_id: '',
        scope: 'manufacturer',
        scope_ref_id: '01HX0000000000000000000005',
        prefix: 'A-',
        current_seq: 0,
        digits: 6,
        updated_at: NOW,
      }).success,
    ).toBe(true)
  })

  it('rejects template scope with mismatched ref', () => {
    expect(
      codeCounterSchema.safeParse({
        template_id: '01HX0000000000000000000006',
        scope: 'template',
        scope_ref_id: '01HX0000000000000000000007',
        prefix: '',
        current_seq: 0,
        digits: 6,
        updated_at: NOW,
      }).success,
    ).toBe(false)
  })

  it('rejects global scope with a ref and digits out of range', () => {
    expect(
      codeCounterSchema.safeParse({
        template_id: '',
        scope: 'global',
        scope_ref_id: 'x',
        prefix: '',
        current_seq: 0,
        digits: 6,
        updated_at: NOW,
      }).success,
    ).toBe(false)
    expect(
      codeCounterSchema.safeParse({
        template_id: '',
        scope: 'global',
        scope_ref_id: '',
        prefix: '',
        current_seq: 0,
        digits: 11,
        updated_at: NOW,
      }).success,
    ).toBe(false)
  })
})

describe('T25/T26 sync and change schemas', () => {
  it('accepts sync state defaults', () => {
    expect(
      syncStateSchema.safeParse({
        peer_device_id: 'mobile',
        peer_name: 'Telefon',
        peer_token: null,
        last_sent_seq: 0,
        last_received_seq: 0,
        last_sync_at: null,
        sync_status: 'idle',
        updated_at: NOW,
      }).success,
    ).toBe(true)
  })

  it('accepts source=remote and rejects unknown sources', () => {
    const log = {
      change_id: '01HX0000000000000000000008',
      seq: 1,
      device_id: 'desktop',
      entity_type: 'product' as const,
      entity_id: '01HX0000000000000000000001',
      field: '__entity__',
      action: 'create' as const,
      old_value: null,
      new_value: { sygnatura: 'A-000001' },
      source: 'remote' as const,
      changed_at: NOW,
    }
    expect(changeLogSchema.safeParse(log).success).toBe(true)
    expect(changeLogSchema.safeParse({ ...log, source: 'cloud' }).success).toBe(false)
  })
})

describe('type-level create input', () => {
  it('rejects unknown system fields at runtime as well', () => {
    expect(
      productCreateInputSchema.safeParse({ name: 'x', category_id: '1', safety_info_confirmed: true })
        .success,
    ).toBe(false)
  })

  it('keeps ProductCreateInput free of system fields', () => {
    function typeLevelChecks(): void {
      // @ts-expect-error safety_info_confirmed 不得出现在创建入参
      const withSafety: ProductCreateInput = { name: 'x', category_id: '1', safety_info_confirmed: false }
      // @ts-expect-error product_status 不得出现在创建入参
      const withStatus: ProductCreateInput = { name: 'x', category_id: '1', product_status: 'draft' }
      // @ts-expect-error deleted_at 不得出现在创建入参
      const withDeleted: ProductCreateInput = { name: 'x', category_id: '1', deleted_at: null }
      void [withSafety, withStatus, withDeleted]
    }
    void typeLevelChecks
    expect(true).toBe(true)
  })
})
