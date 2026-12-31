// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ImportMappingRecord, ImportPreviewResult } from '../src/api'
import ImportWizardPage from '../src/pages/ImportWizardPage.vue'
import { useImportStore } from '../src/stores/import'

const HEADERS = ['GTIN', 'EXTERNAL_ID', 'NAME', 'STOCK', 'PRICE', 'MPN', 'DESCRIPTION', 'CATEGORY', 'BRAND']

const inspectResult = {
  file_path: '/tmp/import.csv',
  encoding: 'utf-8-bom' as const,
  delimiter: ',' as const,
  headers: HEADERS,
  header_signature: HEADERS,
  sample_rows: [
    ['5901234123457', 'IMP-001', 'Produkt A', '5', '12.50', 'MPN-1', 'Opis A', 'AGD/Kuchnia', 'MarkaX'],
  ],
  total_rows: 3,
}

const previewResult: ImportPreviewResult = {
  total: 3,
  error_count: 1,
  duplicate_count: 1,
  conflict_count: 0,
  preview_rows: [
    { row: 2, sygnatura: 'IMP-001', name: 'Produkt A', status: 'ok', issues: [] },
    {
      row: 3,
      sygnatura: 'IMP-002',
      name: 'Produkt B',
      status: 'error',
      issues: [{ code: 'PRICE_INVALID', message: '价格非法：abc', severity: 'error', field: 'price' }],
    },
    {
      row: 4,
      sygnatura: 'IMP-003',
      name: 'Produkt C',
      status: 'duplicate',
      issues: [{ code: 'SYGNATURA_DUPLICATE', message: '该 EXTERNAL_ID 已存在，跳过该行', severity: 'error', field: 'sygnatura' }],
    },
  ],
}

const commitResult = {
  created: 1,
  failed: 2,
  errors: [
    { row: 3, csv_column: 'PRICE', field: 'price', code: 'PRICE_INVALID', message: '价格非法：abc', raw_value: 'abc' },
    { row: 4, csv_column: 'EXTERNAL_ID', field: 'sygnatura', code: 'SYGNATURA_DUPLICATE', message: '该 EXTERNAL_ID 已存在，跳过该行', raw_value: 'IMP-003' },
  ],
}

const savedMapping: ImportMappingRecord = {
  mapping_id: 'map_1',
  name: '官方模板',
  encoding: 'utf-8-bom',
  delimiter: ',',
  header_signature: HEADERS,
  field_map: { GTIN: 'gtin', EXTERNAL_ID: 'sygnatura', NAME: 'name', STOCK: 'stock', PRICE: 'price', MPN: 'manufacturer_code', DESCRIPTION: 'description', CATEGORY: 'category_path', BRAND: 'brand' },
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

function installApi() {
  const api = {
    openCsvDialog: vi.fn(async () => ({ ok: true, data: '/tmp/import.csv' })),
    inspectCsv: vi.fn(async () => ({ ok: true, data: inspectResult })),
    listMappings: vi.fn(async () => ({ ok: true, data: [savedMapping] })),
    listTemplates: vi.fn(async () => ({
      ok: true,
      data: [
        {
          template_id: 't1',
          name: '补空模板',
          template_type: 'global',
          priority: 10,
          match_rules: {},
          defaults: {},
          category_defaults: {},
          field_policies: {},
          manufacturer_profile_id: null,
          responsible_person_profile_id: null,
          safety_info_template_id: null,
          version: 1,
          created_at: '2026-01-01T00:00:00.000Z',
          updated_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    })),
    previewImport: vi.fn(async () => ({ ok: true, data: previewResult })),
    commitImport: vi.fn(async () => ({ ok: true, data: commitResult })),
    saveCsvDialog: vi.fn(async () => ({ ok: true, data: '/tmp/errors.csv' })),
    saveImportErrorReport: vi.fn(async () => ({ ok: true, data: null })),
    saveMapping: vi.fn(async () => ({ ok: true, data: savedMapping })),
    deleteMapping: vi.fn(async () => ({ ok: true, data: null })),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  const button = wrapper.findAll('button').find((node) => node.text().includes(text))
  expect(button, `缺少按钮：${text}`).toBeTruthy()
  return button!
}

async function mountPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const Wrapper = defineComponent({
    components: { NMessageProvider, ImportWizardPage },
    template: '<NMessageProvider><ImportWizardPage /></NMessageProvider>',
  })
  const wrapper = mount(Wrapper, { global: { plugins: [pinia] }, attachTo: document.body })
  await flush()
  return { wrapper, store: useImportStore() }
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('CSV 导入向导', () => {
  it('四步走完：选文件 → 映射 → 预览（错误行高亮）→ 结果并下载错误报告', async () => {
    const api = installApi()
    const { wrapper, store } = await mountPage()

    // 第一步：选择文件并识别
    await buttonByText(wrapper, '选择 CSV 文件').trigger('click')
    await flush()
    expect(api.openCsvDialog).toHaveBeenCalledTimes(1)
    expect(api.inspectCsv).toHaveBeenCalledTimes(1)
    expect(store.encoding).toBe('utf-8-bom')
    expect(store.fieldMap.EXTERNAL_ID).toBe('sygnatura')
    expect(wrapper.text()).toContain('数据行：3')

    // 第二步：映射（历史映射已自动套用，必填齐全）
    await buttonByText(wrapper, '下一步：字段映射').trigger('click')
    await flush()
    expect(store.step).toBe(2)
    expect(store.missingTargets).toEqual([])
    expect(wrapper.text()).toContain('CSV 列名')

    // 第三步：预览，错误行红色、已存在行黄色
    await buttonByText(wrapper, '下一步：预览').trigger('click')
    await flush()
    expect(api.previewImport).toHaveBeenCalledTimes(1)
    expect(store.step).toBe(3)
    expect(wrapper.findAll('tr.bg-red-50')).toHaveLength(1)
    expect(wrapper.findAll('tr.bg-amber-50')).toHaveLength(1)

    // 切换“套模板”后重新预览
    await wrapper.find('.n-switch').trigger('click')
    await flush()
    expect(api.previewImport).toHaveBeenCalledTimes(2)
    expect((api.previewImport.mock.calls[1]?.[0] as { limit: number }).limit).toBe(50)

    // 提交并进入结果页
    await buttonByText(wrapper, '开始导入').trigger('click')
    await flush()
    expect(api.commitImport).toHaveBeenCalledTimes(1)
    expect(store.step).toBe(4)
    expect(wrapper.text()).toContain('成功 1 行，失败 2 行')

    // 下载错误报告：走保存对话框 + 纯对象 issues
    await buttonByText(wrapper, '下载错误报告').trigger('click')
    await flush()
    expect(api.saveCsvDialog).toHaveBeenCalledTimes(1)
    expect(api.saveImportErrorReport).toHaveBeenCalledTimes(1)
    const payload = api.saveImportErrorReport.mock.calls[0]?.[0] as {
      filePath: string
      issues: Array<{ row: number; code: string }>
    }
    expect(payload.filePath).toBe('/tmp/errors.csv')
    expect(payload.issues).toHaveLength(2)
    expect(payload.issues[0]?.row).toBe(3)
    expect(payload.issues[0]?.code).toBe('PRICE_INVALID')

    wrapper.unmount()
  })

  it('必填映射缺失时禁止进入预览', async () => {
    installApi()
    const { wrapper, store } = await mountPage()

    await buttonByText(wrapper, '选择 CSV 文件').trigger('click')
    await flush()
    await buttonByText(wrapper, '下一步：字段映射').trigger('click')
    await flush()

    store.fieldMap.PRICE = '__ignore__'
    await flush()
    expect(store.missingTargets).toContain('price')
    const next = buttonByText(wrapper, '下一步：预览')
    expect(next.attributes('disabled')).toBeDefined()

    wrapper.unmount()
  })
})
