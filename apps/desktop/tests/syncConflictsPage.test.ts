// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SyncConflict, SyncOverview } from '../src/api'
import SyncConflictsPage from '../src/pages/SyncConflictsPage.vue'
import SyncPage from '../src/pages/SyncPage.vue'
import { useSyncStore } from '../src/stores/sync'

const overview: SyncOverview = {
  identity: { device_id: 'dev_desktop_01', device_name: 'Desktop', created_at: '2026-01-01T00:00:00.000Z' },
  server: { port: 9527, lan_ip: '192.168.1.5', url: 'allegro-sync://x', qr_data_url: '' },
  tokens: [],
  peers: [
    {
      peer_device_id: 'dev_mobile_01',
      peer_name: 'Phone B',
      last_sent_seq: 0,
      last_received_seq: 0,
      last_sync_at: null,
      sync_status: 'blocked_by_conflict',
    },
  ],
  auto_pull_on_enter: false,
  unresolved_conflict_count: 1,
}

function conflict(overrides: Partial<SyncConflict> = {}): SyncConflict {
  return {
    conflict_id: 'c1',
    entity_type: 'product',
    entity_id: 'p1',
    field: 'name',
    base_value: 'Base',
    local_value: 'A2',
    remote_value: 'B2',
    local_changed_at: '2026-01-01T12:00:00.000Z',
    remote_changed_at: '2026-01-01T12:00:00.000Z',
    local_device_id: 'dev_desktop_01',
    remote_device_id: 'dev_mobile_01',
    local_seq: 2,
    remote_seq: 3,
    status: 'unresolved',
    resolution: null,
    resolved_value: null,
    resolved_at: null,
    created_at: '2026-01-01T12:00:00.000Z',
    updated_at: '2026-01-01T12:00:00.000Z',
    peer_name: 'Phone B',
    ...overrides,
  }
}

function installApi(conflicts: SyncConflict[] = [conflict()]) {
  const api = {
    getSyncOverview: vi.fn(async () => ({ ok: true, data: overview })),
    getSyncConflicts: vi.fn(async () => ({ ok: true, data: { conflicts, unresolved: conflicts.length } })),
    getSyncAssetMode: vi.fn(async () => ({ ok: true, data: { mode: 'on_demand' } })),
    resolveSyncConflict: vi.fn(async (_id: string, resolution: string) => ({
      ok: true,
      data: {
        resolved: conflict({ status: 'resolved', resolution: resolution as 'keep_local' }),
        applied_fields: ['name'],
        unresolved: 0,
        unlocked: true,
        conflicts: [conflict()],
        overview: { ...overview, unresolved_conflict_count: 0 },
      },
    })),
    runSync: vi.fn(async () => ({ ok: true, data: { results: [], overview } })),
    setSyncAssetMode: vi.fn(async () => ({ ok: true, data: overview })),
    renameSyncDevice: vi.fn(async () => ({ ok: true, data: overview })),
    generatePairToken: vi.fn(async () => ({ ok: true, data: overview })),
    revokePairToken: vi.fn(async () => ({ ok: true, data: overview })),
    revokeAllPairTokens: vi.fn(async () => ({ ok: true, data: overview })),
    removeSyncPeer: vi.fn(async () => ({ ok: true, data: overview })),
    setSyncAutoPull: vi.fn(async () => ({ ok: true, data: overview })),
    fetchSyncAsset: vi.fn(async () => ({ ok: true, data: { asset_id: 'a1', stored: true, skipped: false } })),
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
      { path: '/sync', name: 'sync', component: SyncPage },
      { path: '/sync/conflicts', name: 'sync-conflicts', component: SyncConflictsPage },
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
  return { wrapper, store: useSyncStore() }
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

describe('冲突处理页', () => {
  it('渲染双语字段名与本机/对端值，三种动作分别调用对应 resolution', async () => {
    const api = installApi()
    const { wrapper, store } = await mountAt('/sync/conflicts')

    expect(store.unresolved).toBe(1)
    expect(wrapper.text()).toContain('标题：Tytuł')
    expect(wrapper.text()).toContain('A2')
    expect(wrapper.text()).toContain('B2')
    expect(wrapper.text()).toContain('Phone B')
    expect(wrapper.text()).toContain('同步已阻塞')

    await buttonByText(wrapper, '保留本机').trigger('click')
    await flush()
    expect(api.resolveSyncConflict).toHaveBeenCalledTimes(1)
    expect(api.resolveSyncConflict.mock.calls[0]?.[0]).toBe('c1')
    expect(api.resolveSyncConflict.mock.calls[0]?.[1]).toBe('keep_local')
    expect(store.unresolved).toBe(0)

    await buttonByText(wrapper, '保留对端').trigger('click')
    await flush()
    expect(api.resolveSyncConflict.mock.calls[1]?.[1]).toBe('keep_remote')

    wrapper.unmount()
  })

  it('手动合并弹窗提交后以 manual 调用并传纯对象值', async () => {
    const api = installApi()
    const { wrapper } = await mountAt('/sync/conflicts')

    await buttonByText(wrapper, '手动合并').trigger('click')
    await flush()
    const textarea = document.querySelector('textarea')
    expect(textarea).toBeTruthy()
    textarea!.value = 'Merged'
    textarea!.dispatchEvent(new Event('input'))
    await flush()
    const confirm = Array.from(document.querySelectorAll('button')).find((node) =>
      node.textContent?.includes('确认合并'),
    )
    expect(confirm).toBeTruthy()
    confirm!.click()
    await flush()

    const call = api.resolveSyncConflict.mock.calls.at(-1) as unknown as [string, string, unknown]
    expect(call[1]).toBe('manual')
    expect(call[2]).toBe('Merged')
    expect(Object.getPrototypeOf(call[2])).toBe(String.prototype)

    wrapper.unmount()
  })
})

describe('同步页阻塞态', () => {
  it('存在未解决冲突时显示阻塞提示且「立即同步」禁用', async () => {
    installApi()
    const { wrapper, store } = await mountAt('/sync')

    expect(store.blocked).toBe(true)
    expect(wrapper.text()).toContain('未解决冲突，同步已阻塞')
    expect(buttonByText(wrapper, '立即同步').attributes('disabled')).toBeDefined()

    wrapper.unmount()
  })
})
