// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ExportJobRecord, ExportPreviewResult } from '../src/api'
import ExportJobsPage from '../src/pages/ExportJobsPage.vue'
import ExportPage from '../src/pages/ExportPage.vue'
import { useExportStore } from '../src/stores/export'

const COLUMNS = [
  { key: 'GTIN', label: 'GTIN', source: 'fixed' as const },
  { key: 'EXTERNAL_ID', label: 'EXTERNAL_ID', source: 'fixed' as const },
  { key: 'NAME', label: 'NAME', source: 'fixed' as const },
  { key: 'STOCK', label: 'STOCK', source: 'fixed' as const },
  { key: 'PRICE', label: 'PRICE', source: 'fixed' as const },
  { key: 'MPN', label: 'MPN', source: 'fixed' as const },
  { key: 'DESCRIPTION', label: 'DESCRIPTION', source: 'fixed' as const },
  { key: 'CATEGORY', label: 'CATEGORY', source: 'fixed' as const },
  { key: 'BRAND', label: 'BRAND', source: 'fixed' as const },
  { key: 'category_params.COLOR', label: 'Kolor', source: 'category_param' as const },
]

function previewOf(blocked: boolean): ExportPreviewResult {
  return {
    selected_count: 2,
    can_export: !blocked,
    columns: COLUMNS,
    rows: [
      {
        product_id: 'p1',
        sygnatura: 'EXP-001',
        name: 'Produkt A',
        product_status: 'ready',
        blocked,
        values: { EXTERNAL_ID: 'EXP-001', NAME: 'Produkt A', PRICE: '12.50', 'category_params.COLOR': 'Czerwony' },
      },
      {
        product_id: 'p2',
        sygnatura: 'EXP-002',
        name: 'Produkt B',
        product_status: 'ready',
        blocked: false,
        values: { EXTERNAL_ID: 'EXP-002', NAME: 'Produkt B', PRICE: '9.00' },
      },
    ],
    warnings_count: blocked ? 0 : 1,
    warnings: blocked
      ? []
      : [{ code: 'REQUIRED_MISSING', field: 'listing_settings', message: '未配置上架设置', severity: 'warning' }],
    blocked: blocked
      ? [
          {
            product_id: 'p1',
            sygnatura: 'EXP-001',
            issues: [
              { code: 'SAFETY_NOT_CONFIRMED', field: 'safety_info_confirmed', message: '安全信息必须人工确认', severity: 'error' },
            ],
          },
        ]
      : [],
    issues: [],
  }
}

const succeededJob: ExportJobRecord = {
  job_id: 'job_1',
  file_name: 'allegro_export_20260101_1200.csv',
  file_path: '/tmp/allegro_export_20260101_1200.csv',
  template_id: null,
  template_version: null,
  selected_count: 2,
  warnings_count: 1,
  status: 'succeeded',
  error_message: null,
  validation_snapshot: null,
  created_at: '2026-01-01T12:00:00.000Z',
  finished_at: '2026-01-01T12:00:01.000Z',
}

const failedJob: ExportJobRecord = {
  ...succeededJob,
  job_id: 'job_2',
  file_path: '',
  status: 'failed',
  error_message: '导出校验未通过',
  warnings_count: 0,
}

function installApi(blocked: boolean) {
  const api = {
    previewExport: vi.fn(async () => ({ ok: true, data: previewOf(blocked) })),
    saveExportDialog: vi.fn(async () => ({ ok: true, data: '/tmp/out.csv' })),
    runExport: vi.fn(async () => ({ ok: true, data: succeededJob })),
    savePackDialog: vi.fn(async () => ({ ok: true, data: '/tmp/pack.allegro-pack' })),
    exportPack: vi.fn(async (_ids: string[], filePath: string, includesAssets: boolean) => ({
      ok: true,
      data: {
        job_id: 'job_pack',
        file_path: filePath,
        file_name: 'pack.allegro-pack',
        size: 2048,
        sha256: 'b'.repeat(64),
        record_count: 4,
        asset_count: 1,
        skipped_url_assets: 2,
        includes_assets: includesAssets,
        export_type: 'full' as const,
      },
    })),
    listExportJobs: vi.fn(async () => ({ ok: true, data: [succeededJob, failedJob] })),
    cancelExportJob: vi.fn(async () => ({ ok: true, data: { ...succeededJob, status: 'cancelled' } })),
    saveCsvDialog: vi.fn(async (defaultPath?: string) => ({ ok: true, data: defaultPath ? `/tmp/${defaultPath}` : '/tmp/report.csv' })),
    saveExportErrorReport: vi.fn(async () => ({ ok: true, data: null })),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function mountAt(path: string) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/export', name: 'export', component: ExportPage },
      { path: '/export/jobs', name: 'export-jobs', component: ExportJobsPage },
    ],
  })
  await router.push(path)
  await router.isReady()
  const Wrapper = defineComponent({
    components: { NMessageProvider },
    template: '<NMessageProvider><router-view /></NMessageProvider>',
  })
  const wrapper = mount(Wrapper, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flush()
  return { wrapper, store: useExportStore(), router }
}

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  const button = wrapper.findAll('button').find((node) => node.text().includes(text))
  expect(button, `缺少按钮：${text}`).toBeTruthy()
  return button!
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('导出预览页', () => {
  it('按路由带入选中商品，渲染固定列 + 动态参数列；blocked 时禁止导出', async () => {
    const api = installApi(true)
    const { wrapper, store } = await mountAt('/export?ids=p1,p2')

    expect(api.previewExport).toHaveBeenCalledTimes(1)
    expect(api.previewExport.mock.calls[0]?.[0]).toEqual(['p1', 'p2'])
    expect(store.blockedCount).toBe(1)
    expect(store.canExport).toBe(false)

    expect(wrapper.text()).toContain('EXP-001')
    expect(wrapper.text()).toContain('Kolor')
    expect(wrapper.text()).toContain('Czerwony')
    expect(wrapper.text()).toContain('安全信息必须人工确认')
    expect(buttonByText(wrapper, '选择保存位置并导出').attributes('disabled')).toBeDefined()

    wrapper.unmount()
  })

  it('T216 阻断时可下载错误报告：saveCsv 取路径后按 blocked 明细落盘', async () => {
    const api = installApi(true)
    const { wrapper, store } = await mountAt('/export?ids=p1,p2')

    const button = buttonByText(wrapper, '下载错误报告')
    await button.trigger('click')
    await flush()

    expect(api.saveCsvDialog).toHaveBeenCalledTimes(1)
    expect(String(api.saveCsvDialog.mock.calls[0]?.[0]).startsWith('export_errors_')).toBe(true)
    expect(api.saveExportErrorReport).toHaveBeenCalledTimes(1)
    const payload = api.saveExportErrorReport.mock.calls[0]?.[0] as {
      filePath: string
      blocked: Array<{ product_id: string; issues: Array<{ code: string; message: string }> }>
    }
    expect(payload.filePath).toContain('export_errors_')
    expect(payload.blocked).toHaveLength(1)
    expect(payload.blocked[0]?.product_id).toBe('p1')
    expect(payload.blocked[0]?.issues[0]?.code).toBe('SAFETY_NOT_CONFIRMED')
    expect(store.error).toBe('')

    wrapper.unmount()
  })

  it('T217 无阻断时不出现下载错误报告按钮', async () => {
    installApi(false)
    const { wrapper } = await mountAt('/export?ids=p1,p2')

    const hasButton = wrapper.findAll('button').some((node) => node.text().includes('下载错误报告'))
    expect(hasButton).toBe(false)

    wrapper.unmount()
  })

  it('无阻断时选择保存位置并导出，IPC 传纯数组', async () => {
    const api = installApi(false)
    const { wrapper, store } = await mountAt('/export?ids=p1,p2')

    expect(store.canExport).toBe(true)
    expect(wrapper.text()).toContain('未配置上架设置')
    expect(buttonByText(wrapper, '选择保存位置并导出').attributes('disabled')).toBeUndefined()

    await buttonByText(wrapper, '选择保存位置并导出').trigger('click')
    await flush()

    expect(api.saveExportDialog).toHaveBeenCalledTimes(1)
    expect(api.runExport).toHaveBeenCalledTimes(1)
    const payload = api.runExport.mock.calls[0] as unknown as [string[], string]
    expect(payload[0]).toEqual(['p1', 'p2'])
    expect(Array.isArray(payload[0])).toBe(true)
    expect(payload[1]).toBe('/tmp/out.csv')
    expect(store.lastFile).toBe('/tmp/allegro_export_20260101_1200.csv')
    expect(wrapper.text()).toContain('最近导出文件：/tmp/allegro_export_20260101_1200.csv')

    wrapper.unmount()
  })

  it('导出离线包：开关控制是否带图片，成功后展示包概览', async () => {
    const api = installApi(false)
    const { wrapper, store } = await mountAt('/export?ids=p1,p2')

    expect(store.includesAssets).toBe(true)
    await wrapper.find('.n-switch').trigger('click')
    await flush()
    expect(store.includesAssets).toBe(false)

    await buttonByText(wrapper, '导出离线包').trigger('click')
    await flush()

    expect(api.savePackDialog).toHaveBeenCalledTimes(1)
    expect(api.exportPack).toHaveBeenCalledTimes(1)
    const payload = api.exportPack.mock.calls[0] as unknown as [string[], string, boolean]
    expect(payload[0]).toEqual(['p1', 'p2'])
    expect(payload[1]).toBe('/tmp/pack.allegro-pack')
    expect(payload[2]).toBe(false)

    expect(wrapper.text()).toContain('离线包概览')
    expect(wrapper.text()).toContain('记录数：4（含资产 1）')
    expect(wrapper.text()).toContain('仅元数据（不含二进制）')
    expect(wrapper.text()).toContain('跳过 2 张无本地文件的图片')
    expect(wrapper.text()).toContain('b'.repeat(64))

    wrapper.unmount()
  })
})

describe('导出记录页', () => {
  it('展示状态、商品数、警告数与失败原因，并可按任务取消', async () => {
    const api = installApi(false)
    const { wrapper, store } = await mountAt('/export/jobs')

    expect(api.listExportJobs).toHaveBeenCalledTimes(1)
    expect(store.jobs).toHaveLength(2)
    expect(wrapper.text()).toContain('成功')
    expect(wrapper.text()).toContain('失败')
    expect(wrapper.text()).toContain('导出校验未通过')
    expect(wrapper.text()).toContain('/tmp/allegro_export_20260101_1200.csv')

    store.jobs = [{ ...succeededJob, job_id: 'job_3', status: 'queued', file_path: '' }]
    await flush()
    await buttonByText(wrapper, '取消').trigger('click')
    await flush()
    expect(api.cancelExportJob).toHaveBeenCalledWith('job_3')
    expect(api.listExportJobs).toHaveBeenCalledTimes(2)

    wrapper.unmount()
  })
})
