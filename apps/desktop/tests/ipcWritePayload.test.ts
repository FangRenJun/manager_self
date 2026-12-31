// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, nextTick, reactive } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import ProductFormPage from '../src/pages/ProductFormPage.vue'
import { buildSafetyInfo } from '../src/util/gpsr'
import { toPlainListingSettings } from '../src/util/ipc-payload'

const stubPage = defineComponent({ name: 'StubPage', render: () => null })

const listingSettings = {
  delivery_method: 'courier' as const,
  payment_method: 'bank_transfer' as const,
  ship_from_country: 'PL' as const,
  shipping_rates: [{ id: '01HX0000000000000000000001', name: 'Kurier', price: 12.99 }],
  warehouses: [
    {
      id: '01HX0000000000000000000002',
      name: 'Magazyn',
      address_line: 'ul. Testowa 1',
      postal_city: '00-001 Warszawa',
      country: 'PL',
    },
  ],
  return_addresses: [],
  payment_note: null,
}

const safetyInfo = buildSafetyInfo({
  kind: 'gpsr',
  responsible_person: { name: 'Jan Kowalski', address: 'ul. Testowa 1', email: 'a@b.pl', phone: '123' },
  declarations: { gpsr_compliant: true },
})!

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('写路径 IPC 入参必须可 structuredClone', () => {
  it('reactive 表单对象直接 clone 会抛错（反向断言）', () => {
    const form = reactive({
      name: 'Zabawka',
      listing_settings: { ...listingSettings },
      safety_info: safetyInfo,
    })
    expect(() => structuredClone(form)).toThrow()
    expect(() => structuredClone(form.listing_settings)).toThrow()
  })

  it('toPlainListingSettings 逐字段重建后可 clone，数组项不再是 Proxy', () => {
    const source = reactive({
      listing_settings: {
        ...listingSettings,
        shipping_rates: listingSettings.shipping_rates.map((row) => ({ ...row })),
        warehouses: listingSettings.warehouses.map((row) => ({ ...row })),
      },
    })
    expect(() => structuredClone(source.listing_settings)).toThrow()

    const plain = toPlainListingSettings(source.listing_settings)
    expect(plain).not.toBeNull()
    const cloned = structuredClone(plain)
    expect(cloned).toEqual({
      delivery_method: 'courier',
      payment_method: 'bank_transfer',
      shipping_time: null,
      return_period: null,
      ship_from_country: 'PL',
      shipping_rates: [{ id: '01HX0000000000000000000001', name: 'Kurier', price: 12.99 }],
      warehouses: [
        {
          id: '01HX0000000000000000000002',
          name: 'Magazyn',
          address_line: 'ul. Testowa 1',
          postal_city: '00-001 Warszawa',
          country: 'PL',
        },
      ],
      return_addresses: [],
      payment_note: null,
    })
  })

  it('结构化 safety_info（JSON 字符串）可 clone，且保留 GPSR 结构', () => {
    const plain = toPlainListingSettings(null)
    expect(plain).toBeNull()
    const cloned = structuredClone({ safety_info: safetyInfo })
    expect(typeof cloned.safety_info).toBe('string')
    expect(JSON.parse(cloned.safety_info)).toMatchObject({ kind: 'gpsr' })
  })

  it('编辑页保存：含自定义数组的 listing_settings 与结构化 safety_info 的 patch 可 clone', async () => {
    const detail = {
      product: {
        product_id: 'p1',
        sygnatura: 'DEV-000001',
        sygnatura_manual_override: false,
        name: 'Zabawka',
        category_id: '259497',
        category_path: null,
        offer_product_mode: 'single',
        gtin: null,
        brand: 'bez marki',
        condition: 'new',
        manufacturer_code: null,
        package_condition: null,
        price: 10,
        stock: 1,
        description: null,
        description_language: 'polski',
        safety_info: safetyInfo,
        safety_info_confirmed: false,
        manufacturer_profile_id: null,
        manufacturer_snapshot: null,
        responsible_person_profile_id: null,
        responsible_person_snapshot: null,
        category_params: {},
        listing_settings: { ...listingSettings },
        product_status: 'draft',
        deleted_at: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      assets: [],
      changeLogs: [],
    }

    const api = {
      updateProduct: vi.fn(async () => ({ ok: true, data: null })),
      createProduct: vi.fn(async () => ({ ok: true, data: { productId: 'p9' } })),
      listProducts: vi.fn(async () => ({ ok: true, data: { items: [], total: 0 } })),
      getProduct: vi.fn(async () => ({ ok: true, data: detail })),
      listProfiles: vi.fn(async () => ({ ok: true, data: [] })),
      listTemplates: vi.fn(async () => ({ ok: true, data: [] })),
      listCategories: vi.fn(async () => ({ ok: true, data: [] })),
      listSafetyInfoTemplates: vi.fn(async () => ({ ok: true, data: [] })),
    }
    ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/products', name: 'products', component: stubPage },
        { path: '/products/new', name: 'product-new', component: stubPage },
        { path: '/products/:id/edit', name: 'product-edit', component: stubPage },
      ],
    })
    const pinia = createPinia()
    setActivePinia(pinia)
    await router.push('/products/p1/edit')
    await router.isReady()

    const Host = defineComponent({
      components: { NMessageProvider, ProductFormPage },
      template: '<NMessageProvider><ProductFormPage /></NMessageProvider>',
    })
    const wrapper = mount(Host, { global: { plugins: [router, pinia] }, attachTo: document.body })
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    const save = wrapper.findAll('button').find((node) => node.text() === '保存')
    expect(save).toBeTruthy()
    await save!.trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(api.updateProduct).toHaveBeenCalledTimes(1)
    const patch = api.updateProduct.mock.calls[0]![1] as Record<string, unknown>
    expect(() => structuredClone(patch)).not.toThrow()
    expect(patch.listing_settings).toMatchObject({
      delivery_method: 'courier',
      shipping_rates: [{ id: '01HX0000000000000000000001', name: 'Kurier', price: 12.99 }],
    })
    expect(typeof patch.safety_info).toBe('string')
    wrapper.unmount()
  })
})
