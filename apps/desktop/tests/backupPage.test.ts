// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BackupSummary } from '../src/api'
import BackupPage from '../src/pages/BackupPage.vue'

const summary: BackupSummary = {
  file_path: 'C:\\backup\\allegro_backup_20260102_100000.sqlite',
  file_size: 123456,
  user_version: 3,
  tables: [
    { name: 'app_settings', rows: 2 },
    { name: 'change_logs', rows: 5 },
    { name: 'change_log_peer_state', rows: 1 },
    { name: 'conflict_logs', rows: 1 },
    { name: 'products', rows: 3 },
  ],
}

function installApi() {
  const api = {
    saveDbDialog: vi.fn(async () => ({ ok: true, data: 'C:\\backup\\snap.sqlite' })),
    createBackup: vi.fn(async (_filePath: string) => ({ ok: true, data: summary })),
    openDbDialog: vi.fn(async () => ({ ok: true, data: 'C:\\backup\\snap.sqlite' })),
    verifyBackup: vi.fn(async (_filePath: string) => ({ ok: true, data: summary })),
    restoreBackup: vi.fn(async () => ({
      ok: true,
      data: { restored: summary, safe_copy_path: 'C:\\backup\\allegro_pre_restore.sqlite' },
    })),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

async function mountPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'home', component: defineComponent({ render: () => h('div') }) },
      { path: '/backup', name: 'backup', component: BackupPage },
    ],
  })
  await router.push('/backup')
  await router.isReady()
  const Wrapper = defineComponent({
    components: { NMessageProvider },
    template: '<NMessageProvider><router-view /></NMessageProvider>',
  })
  const wrapper = mount(Wrapper, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flush()
  return { wrapper, pinia }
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

describe('备份恢复页', () => {
  it('T221 创建备份走对话框并展示摘要；恢复需二次确认后调用接口并显示安全副本', async () => {
    const api = installApi()
    const { wrapper } = await mountPage()

    expect(wrapper.text()).toContain('数据备份与恢复')

    await buttonByText(wrapper, '创建备份').trigger('click')
    await flush()
    expect(api.saveDbDialog).toHaveBeenCalledTimes(1)
    expect(api.createBackup).toHaveBeenCalledWith('C:\\backup\\snap.sqlite')
    expect(wrapper.text()).toContain('最近一次备份')
    expect(wrapper.text()).toContain('共 5 张表')
    expect(wrapper.text()).toContain('12 行')

    await buttonByText(wrapper, '选择备份文件').trigger('click')
    await flush()
    expect(api.openDbDialog).toHaveBeenCalledTimes(1)
    expect(api.verifyBackup).toHaveBeenCalledWith('C:\\backup\\snap.sqlite')
    expect(wrapper.text()).toContain('change_logs')
    expect(wrapper.text()).toContain('schema 版本')

    await buttonByText(wrapper, '恢复此备份').trigger('click')
    await flush()
    expect(wrapper.text()).toContain('当前数据库将被该备份完整替换')
    expect(api.restoreBackup).not.toHaveBeenCalled()

    await buttonByText(wrapper, '确认恢复').trigger('click')
    await flush()
    expect(api.restoreBackup).toHaveBeenCalledWith('C:\\backup\\allegro_backup_20260102_100000.sqlite')
    expect(wrapper.text()).toContain('恢复完成')
    expect(wrapper.text()).toContain('allegro_pre_restore.sqlite')

    wrapper.unmount()
  })

  it('T222 校验失败时展示错误且不出现恢复按钮', async () => {
    const api = installApi()
    api.verifyBackup.mockResolvedValueOnce({
      ok: false,
      code: 'BACKUP_INVALID',
      message: '备份文件缺少关键表：assets',
    })
    const { wrapper } = await mountPage()

    await buttonByText(wrapper, '选择备份文件').trigger('click')
    await flush()

    expect(wrapper.text()).toContain('备份文件缺少关键表：assets')
    const buttons = wrapper.findAll('button').filter((node) => node.text().includes('恢复此备份'))
    expect(buttons.length).toBe(0)
    expect(api.restoreBackup).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('T223 对话框取消时不调用备份接口', async () => {
    const api = installApi()
    api.saveDbDialog.mockResolvedValueOnce({ ok: true, data: null })
    const { wrapper } = await mountPage()

    await buttonByText(wrapper, '创建备份').trigger('click')
    await flush()

    expect(api.createBackup).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('最近一次备份')

    wrapper.unmount()
  })
})
