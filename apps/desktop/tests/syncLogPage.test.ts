// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider, NSelect } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SyncLogView } from '../src/api'
import SyncLogPage from '../src/pages/SyncLogPage.vue'

const logView: SyncLogView = {
  local_device_id: 'dev_desktop_01',
  peers: [
    {
      peer_device_id: 'dev_mobile_01',
      peer_name: 'Phone B',
      sync_status: 'blocked_by_conflict',
      last_sync_at: '2026-01-02T00:00:00.000Z',
      last_sent_seq: 3,
      last_received_seq: 7,
      pending_count: 4,
    },
  ],
  entries: [
    {
      seq: 7,
      change_id: 'dev_mobile_01:7',
      device_id: 'dev_mobile_01',
      entity_type: 'product',
      entity_id: 'p1',
      field: 'price',
      action: 'update',
      old_value: 100,
      new_value: 200,
      source: 'remote',
      changed_at: '2026-01-02T00:00:00.000Z',
      is_local: false,
    },
    {
      seq: 6,
      change_id: 'dev_desktop_01:6',
      device_id: 'dev_desktop_01',
      entity_type: 'product',
      entity_id: 'p2',
      field: 'name',
      action: 'create',
      old_value: null,
      new_value: 'Nowy produkt',
      source: 'desktop',
      changed_at: '2026-01-01T12:00:00.000Z',
      is_local: true,
    },
  ],
  unresolved_conflict_count: 1,
}

function installApi(view: SyncLogView = logView) {
  const api = {
    getSyncLog: vi.fn(async (_limit?: number, source?: string) => ({
      ok: true,
      data: {
        ...view,
        entries: source ? view.entries.filter((entry) => entry.source === source) : view.entries,
      },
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
    routes: [{ path: '/sync/log', name: 'sync-log', component: SyncLogPage }],
  })
  await router.push('/sync/log')
  await router.isReady()
  const Wrapper = defineComponent({
    components: { NMessageProvider },
    template: '<NMessageProvider><router-view /></NMessageProvider>',
  })
  const wrapper = mount(Wrapper, { global: { plugins: [pinia, router] }, attachTo: document.body })
  await flush()
  return wrapper
}

beforeEach(() => {
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('同步日志页', () => {
  it('挂载即加载：渲染对端水位表与变更流水，双语字段与中文枚举可见', async () => {
    const api = installApi()
    const wrapper = await mountPage()

    expect(api.getSyncLog).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('同步日志')
    expect(wrapper.text()).toContain('Phone B')
    expect(wrapper.text()).toContain('冲突阻塞')
    expect(wrapper.text()).toContain('2026-01-02T00:00:00.000Z')
    // 变更流水：双语字段标签 + 中文来源/动作 + 值展示
    expect(wrapper.text()).toContain('价格：Cena')
    expect(wrapper.text()).toContain('局域网同步')
    expect(wrapper.text()).toContain('Nowy produkt')
    expect(wrapper.text()).toContain('dev_desktop_01（本机）')
    // 未解决冲突提醒
    expect(wrapper.text()).toContain('存在 1 条未解决冲突')
    expect(wrapper.text()).toContain('前往处理冲突')

    wrapper.unmount()
  })

  it('来源过滤切换后按 source 重新请求并更新列表', async () => {
    const api = installApi()
    const wrapper = await mountPage()

    const select = wrapper.findAllComponents(NSelect)[0]!
    await select.vm.$emit('update:value', 'desktop')
    await flush()

    expect(api.getSyncLog).toHaveBeenCalledTimes(2)
    expect(api.getSyncLog.mock.calls[1]).toEqual([undefined, 'desktop'])
    const text = wrapper.text()
    expect(text).toContain('Nowy produkt')
    expect(text).not.toContain('product / p1')

    wrapper.unmount()
  })

  it('接口失败时页面显示错误文案', async () => {
    const api = {
      getSyncLog: vi.fn(async () => ({ ok: false, code: 'INPUT_INVALID', message: '未知变更来源：x' })),
    }
    ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
    const wrapper = await mountPage()
    await flush()

    expect(wrapper.text()).toContain('未知变更来源：x')
    wrapper.unmount()
  })
})
