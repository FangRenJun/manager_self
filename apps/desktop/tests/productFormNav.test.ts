// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NForm, NMessageProvider } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProductDetail, ProductListItem } from '../src/api'
import ProductEditForm from '../src/components/product/ProductEditForm.vue'
import ProductFormPage from '../src/pages/ProductFormPage.vue'

const stubPage = defineComponent({ name: 'StubPage', render: () => null })

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/products', name: 'products', component: stubPage },
      { path: '/products/new', name: 'product-new', component: stubPage },
      { path: '/products/:id/edit', name: 'product-edit', component: stubPage },
    ],
  })
}

const item: ProductListItem = {
  product_id: 'p1',
  sygnatura: 'DEV-000001',
  name: 'Zabawka',
  brand: 'bez marki',
  category_path: null,
  product_status: 'draft',
  price: 10,
  stock: 1,
  description_excerpt: '',
  updated_at: '2026-01-01T00:00:00.000Z',
  deleted_at: null,
}

const detail = {
  product: {
    ...item,
    category_id: '259497',
    offer_product_mode: 'single',
    manufacturer_code: null,
    package_condition: null,
    gtin: null,
    description: null,
    description_language: 'polski',
    safety_info: null,
    safety_info_confirmed: false,
    manufacturer_profile_id: null,
    responsible_person_profile_id: null,
  },
  assets: [],
  changeLogs: [],
} as unknown as ProductDetail

interface ApiStub {
  listProducts: ReturnType<typeof vi.fn>
  createProduct: ReturnType<typeof vi.fn>
  updateProduct: ReturnType<typeof vi.fn>
  getProduct: ReturnType<typeof vi.fn>
  listProfiles: ReturnType<typeof vi.fn>
  listTemplates: ReturnType<typeof vi.fn>
  listCategories: ReturnType<typeof vi.fn>
  listSafetyInfoTemplates: ReturnType<typeof vi.fn>
}

function installApi(): ApiStub {
  const api: ApiStub = {
    listProducts: vi.fn(async () => ({ ok: true, data: { items: [item], total: 1 } })),
    createProduct: vi.fn(async () => ({ ok: true, data: { productId: 'p9' } })),
    updateProduct: vi.fn(async () => ({ ok: true, data: null })),
    getProduct: vi.fn(async () => ({ ok: true, data: detail })),
    listProfiles: vi.fn(async () => ({ ok: true, data: [] })),
    listTemplates: vi.fn(async () => ({ ok: true, data: [] })),
    listCategories: vi.fn(async () => ({ ok: true, data: [] })),
    listSafetyInfoTemplates: vi.fn(async () => ({ ok: true, data: [] })),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

async function mountPage(path: string) {
  const router = makeRouter()
  const pinia = createPinia()
  setActivePinia(pinia)
  await router.push(path)
  await router.isReady()
  const Wrapper = defineComponent({
    components: { NMessageProvider, ProductFormPage },
    template: '<NMessageProvider><ProductFormPage /></NMessageProvider>',
  })
  const wrapper = mount(Wrapper, { global: { plugins: [router, pinia] }, attachTo: document.body })
  await wrapper.vm.$nextTick()
  return { wrapper, router }
}

async function clickSave(wrapper: ReturnType<typeof mount>): Promise<void> {
  const button = wrapper.findAll('button').find((node) => node.text() === '保存')
  expect(button).toBeTruthy()
  await button!.trigger('click')
  await new Promise((resolve) => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('商品详情抽屉快速编辑', () => {
  it('表单 label 顶部对齐，与新建/编辑页一致', () => {
    const wrapper = mount(ProductEditForm, {
      props: { product: detail.product },
      attachTo: document.body,
    })
    const form = wrapper.findComponent(NForm)
    expect(form.props('labelPlacement')).toBe('top')
    expect(form.props('labelWidth')).toBeUndefined()
    wrapper.unmount()
  })
})

describe('商品表单保存后跳转', () => {
  it('新建保存成功后返回商品库列表并刷新列表', async () => {
    const api = installApi()
    const { wrapper, router } = await mountPage('/products/new')

    await clickSave(wrapper)

    expect(api.createProduct).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/products')
    expect(api.listProducts).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('编辑页保存成功后停留在当前页', async () => {
    const api = installApi()
    const { wrapper, router } = await mountPage('/products/p1/edit')

    await clickSave(wrapper)

    expect(api.updateProduct).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/products/p1/edit')
    wrapper.unmount()
  })
})
