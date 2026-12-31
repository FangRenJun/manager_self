// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider, NModal, NUpload } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Asset } from '@allegro/core'

import ProductImageUpload from '../src/components/product/ProductImageUpload.vue'

async function flush(times = 3): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function makeAsset(assetId: string): Asset {
  return {
    asset_id: assetId,
    product_id: 'p1',
    file_path: `assets/p1/${assetId}.png`,
    url: null,
    checksum: 'ab'.repeat(32),
    size: 10,
    sort_order: 0,
    is_thumbnail: true,
    is_ai_generated: false,
    needs_ai_watermark: false,
    created_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
  }
}

interface ApiStub {
  addAsset: ReturnType<typeof vi.fn>
  removeAsset: ReturnType<typeof vi.fn>
  getPathForFile: ReturnType<typeof vi.fn>
  listProducts: ReturnType<typeof vi.fn>
  getProduct: ReturnType<typeof vi.fn>
}

function installApi(): ApiStub {
  const api: ApiStub = {
    addAsset: vi.fn(async (input: { productId: string }) => ({
      ok: true,
      data: { ...makeAsset('ast_new'), product_id: input.productId },
    })),
    removeAsset: vi.fn(async () => ({ ok: true, data: null })),
    getPathForFile: vi.fn((file: File) => `C:/fake/${file.name}`),
    listProducts: vi.fn(async () => ({ ok: true, data: { items: [], total: 0 } })),
    getProduct: vi.fn(async () => ({
      ok: true,
      data: { product: { product_id: 'p1' }, assets: [], changeLogs: [] },
    })),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

function pngFile(name = 'a.png'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' })
}

function mountUpload(productId: string | null, assets: Asset[]) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const Wrapper = defineComponent({
    components: { NMessageProvider, ProductImageUpload },
    template: '<NMessageProvider><ProductImageUpload :product-id="pid" :assets="assets" /></NMessageProvider>',
    data: () => ({ pid: productId, assets }),
  })
  return mount(Wrapper, { global: { plugins: [pinia] }, attachTo: document.body })
}

beforeEach(() => {
  document.body.innerHTML = ''
  global.URL.createObjectURL = vi.fn(() => 'blob:preview') as unknown as typeof URL.createObjectURL
  global.URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL
})

describe('ProductImageUpload（T233-T237）', () => {
  it('T233 编辑模式：image-card 列表以已有资产为准', () => {
    installApi()
    const wrapper = mountUpload('p1', [makeAsset('a1')])
    const upload = wrapper.findComponent(NUpload)
    expect(upload.props('listType')).toBe('image-card')
    const fileList = upload.props('fileList') as Array<{ id: string }>
    expect(fileList).toHaveLength(1)
    expect(fileList[0]?.id).toBe('a1')
    wrapper.unmount()
  })

  it('T234 新建模式：选图只暂存，不落库', async () => {
    const api = installApi()
    const wrapper = mountUpload(null, [])
    wrapper.findComponent(NUpload).vm.$emit('update:file-list', [
      { id: 'f1', name: 'a.png', status: 'finished', file: pngFile() },
    ])
    await flush()
    const vm = wrapper.findComponent(ProductImageUpload).vm as unknown as { pendingCount: () => number }
    expect(vm.pendingCount()).toBe(1)
    expect(api.addAsset).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('T235 新建模式：白名单外扩展名被拒绝', async () => {
    const api = installApi()
    const wrapper = mountUpload(null, [])
    wrapper.findComponent(NUpload).vm.$emit('update:file-list', [
      { id: 'f1', name: 'a.gif', status: 'finished', file: new File([1], 'a.gif', { type: 'image/gif' }) },
    ])
    await flush()
    const vm = wrapper.findComponent(ProductImageUpload).vm as unknown as { pendingCount: () => number }
    expect(vm.pendingCount()).toBe(0)
    expect(api.addAsset).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('T236 uploadPending：创建后逐张落库并清空暂存', async () => {
    const api = installApi()
    const wrapper = mountUpload(null, [])
    const upload = wrapper.findComponent(NUpload)
    upload.vm.$emit('update:file-list', [{ id: 'f1', name: 'a.png', status: 'finished', file: pngFile('a.png') }])
    await flush()
    upload.vm.$emit('update:file-list', [
      { id: 'pending-1', name: 'a.png', status: 'finished' },
      { id: 'f2', name: 'b.png', status: 'finished', file: pngFile('b.png') },
    ])
    await flush()
    const vm = wrapper.findComponent(ProductImageUpload).vm as unknown as {
      pendingCount: () => number
      uploadPending: (id: string) => Promise<number>
    }
    expect(vm.pendingCount()).toBe(2)
    const uploaded = await vm.uploadPending('p9')
    expect(uploaded).toBe(2)
    expect(api.addAsset).toHaveBeenCalledTimes(2)
    expect(api.addAsset.mock.calls[0]?.[0]).toMatchObject({ productId: 'p9', sourcePath: 'C:/fake/a.png' })
    expect(vm.pendingCount()).toBe(0)
    wrapper.unmount()
  })

  it('T237 编辑模式：删除需确认，确认后才调 removeAsset', async () => {
    const api = installApi()
    const wrapper = mountUpload('p1', [makeAsset('a1')])
    wrapper.findComponent(NUpload).vm.$emit('update:file-list', [])
    await flush()
    const modal = wrapper.findComponent(NModal)
    expect(modal.props('show')).toBe(true)
    expect(api.removeAsset).not.toHaveBeenCalled()
    modal.vm.$emit('positive-click')
    await flush()
    expect(api.removeAsset).toHaveBeenCalledWith('a1')
    wrapper.unmount()
  })
})
