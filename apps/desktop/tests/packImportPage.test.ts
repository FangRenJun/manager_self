// @vitest-environment jsdom
import { formatFieldLabel } from '@allegro/core/labels'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { PackImportApplyResult, PackImportPreview } from '../src/api'
import PackImportPage from '../src/pages/PackImportPage.vue'
import { usePackImportStore } from '../src/stores/packImport'

const PACK_PATH = '/tmp/allegro_pack_20260304_0506.allegro-pack'

function previewOf(overrides: Partial<PackImportPreview> = {}): PackImportPreview {
  return {
    file_name: 'allegro_pack_20260304_0506.allegro-pack',
    manifest: {
      format: 'allegro-pack',
      pack_version: 1,
      export_type: 'full',
      base_last_seq: 0,
      record_count: 4,
      includes_assets: true,
      created_at: '2026-03-04T05:06:00.000Z',
      device_id: 'dev_desktop_01',
      app_version: '0.1.0',
      checksum_algorithm: 'sha256',
      checksum: 'c'.repeat(64),
    },
    checksum_ok: true,
    payload_ok: true,
    counts: { create: 1, update: 1, conflict: 0, skip: 1, warnings: 1 },
    rows: [
      { entity_type: 'product', entity_id: 'p1', key: 'IMP-001', name: 'Produkt A', action: 'create', fields: ['name', 'price'] },
      { entity_type: 'product', entity_id: 'p2', key: 'IMP-002', name: 'Produkt B', action: 'update', fields: ['price'] },
      { entity_type: 'asset', entity_id: 'a1', key: 'a1', name: '', action: 'skip', fields: [], reason: '与本地一致，无需变更' },
    ],
    assets: { total: 1, in_pack: 1, url_only: 0 },
    missing_profiles: { manufacturer: ['mp_9'], responsible: [], safety_info: [] },
    errors: [],
    warnings: ['将按 id 新建 1 个本地缺失的档案/安全信息模板，已存在的不覆盖'],
    ...overrides,
  }
}

function resultOf(overrides: Partial<PackImportApplyResult> = {}): PackImportApplyResult {
  return {
    file_name: 'allegro_pack_20260304_0506.allegro-pack',
    manifest: previewOf().manifest as PackImportApplyResult['manifest'],
    counts: { create: 1, update: 1, conflict: 1, skip: 1, warnings: 1 },
    applied_fields: 5,
    written_asset_files: 1,
    conflicts: [],
    blocked: true,
    ...overrides,
  }
}

interface MockApi {
  openPackDialog: ReturnType<typeof vi.fn>
  previewPackImport: ReturnType<typeof vi.fn>
  importPack: ReturnType<typeof vi.fn>
}

function mockApi(preview: PackImportPreview | null, result: PackImportApplyResult | null): MockApi {
  const api = {
    openPackDialog: vi.fn(async () => ({ ok: true, data: preview === null ? null : PACK_PATH })),
    previewPackImport: vi.fn(async () => ({ ok: true, data: preview })),
    importPack: vi.fn(async () =>
      result === null
        ? { ok: false, code: 'PACK_IMPORT_BLOCKED', message: '离线包校验未通过，无法导入：校验和不匹配' }
        : { ok: true, data: result },
    ),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

async function flush(): Promise<void> {
  for (let index = 0; index < 4; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function mountPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/pack-import', name: 'pack-import', component: PackImportPage },
      { path: '/export', name: 'export', component: defineComponent({ template: '<div />' }) },
      { path: '/sync/conflicts', name: 'sync-conflicts', component: defineComponent({ template: '<div />' }) },
    ],
  })
  await router.push('/pack-import')
  await router.isReady()
  const wrapper = mount(PackImportPage, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flush()
  return { wrapper, store: usePackImportStore(), router }
}

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  const button = wrapper.findAll('button').find((node) => node.text().includes(text))
  expect(button, `缺少按钮：${text}`).toBeTruthy()
  return button!
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('T191 离线包导入预览渲染', () => {
  it('选择文件后展示包信息、判定计数与警告，且字段用双语标签', async () => {
    mockApi(previewOf(), null)
    const { wrapper, store } = await mountPage()

    expect(wrapper.text()).toContain('尚未选择离线包')
    await buttonByText(wrapper, '选择 .allegro-pack').trigger('click')
    await flush()

    expect(store.filePath).toBe(PACK_PATH)
    expect(store.canImport).toBe(true)
    const text = wrapper.text()
    expect(text).toContain('allegro_pack_20260304_0506.allegro-pack')
    expect(text).toContain('dev_desktop_01')
    expect(text).toContain('新建 1')
    expect(text).toContain('更新 1')
    expect(text).toContain('跳过 1')
    expect(text).toContain('将按 id 新建 1 个本地缺失的档案')
    // 双语字段标签：波兰语：中文（全角冒号）
    expect(formatFieldLabel('price')).toContain('：')
    expect(wrapper.html()).toContain(formatFieldLabel('price'))
    wrapper.unmount()
  })

  it('取消选择文件时不进入预览态，确认导入保持禁用', async () => {
    mockApi(null, null)
    const { wrapper, store } = await mountPage()
    await buttonByText(wrapper, '选择 .allegro-pack').trigger('click')
    await flush()
    expect(store.preview).toBeNull()
    expect(store.filePath).toBe('')
    expect(buttonByText(wrapper, '确认导入').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })
})

describe('T192 校验未通过时禁止导入', () => {
  it('展示错误码与文案，确认导入禁用', async () => {
    mockApi(
      previewOf({
        payload_ok: false,
        checksum_ok: false,
        rows: [],
        counts: { create: 0, update: 0, conflict: 0, skip: 0, warnings: 0 },
        errors: [{ code: 'PACK_CHECKSUM_MISMATCH', message: '校验和不匹配，离线包可能已被篡改或损坏' }],
      }),
      null,
    )
    const { wrapper, store } = await mountPage()
    await buttonByText(wrapper, '选择 .allegro-pack').trigger('click')
    await flush()

    expect(store.canImport).toBe(false)
    expect(buttonByText(wrapper, '确认导入').attributes('disabled')).toBeDefined()
    const text = wrapper.text()
    expect(text).toContain('PACK_CHECKSUM_MISMATCH')
    expect(text).toContain('校验和不匹配，离线包可能已被篡改或损坏')
    wrapper.unmount()
  })
})

describe('T193 应用导入后的结果与阻塞提示', () => {
  it('展示导入结果；存在冲突时提示同步已阻塞并给出冲突页入口', async () => {
    const api = mockApi(previewOf({ counts: { create: 1, update: 1, conflict: 1, skip: 1, warnings: 1 } }), resultOf())
    const { wrapper, store } = await mountPage()
    await buttonByText(wrapper, '选择 .allegro-pack').trigger('click')
    await flush()

    expect(store.hasConflicts).toBe(true)
    expect(wrapper.text()).toContain('存在字段级冲突')

    await buttonByText(wrapper, '确认导入').trigger('click')
    await flush()

    expect(api.importPack).toHaveBeenCalledWith(PACK_PATH)
    // 导入后重新预览同一文件，用以确认落库结果
    expect(api.previewPackImport).toHaveBeenCalledTimes(2)
    expect(store.result?.blocked).toBe(true)
    const text = wrapper.text()
    expect(text).toContain('导入结果')
    expect(text).toContain('写入字段 5')
    expect(text).toContain('落盘图片 1')
    expect(text).toContain('存在未解决冲突，同步已阻塞')
    expect(wrapper.find('a[href="/sync/conflicts"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('后端拒绝时把错误文案落到 store.error，不留下 result', async () => {
    mockApi(previewOf(), null)
    const { wrapper, store } = await mountPage()
    await buttonByText(wrapper, '选择 .allegro-pack').trigger('click')
    await flush()
    await buttonByText(wrapper, '确认导入').trigger('click')
    await flush()

    expect(store.result).toBeNull()
    expect(store.error).toContain('离线包校验未通过')
    expect(wrapper.text()).toContain('导入失败')
    wrapper.unmount()
  })
})
