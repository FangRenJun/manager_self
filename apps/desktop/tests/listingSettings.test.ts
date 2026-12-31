// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { NMessageProvider, NSelect } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, nextTick } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import ListingSettingsFields from '../src/components/product/ListingSettingsFields.vue'
import QuickCreateProfileModal from '../src/components/product/QuickCreateProfileModal.vue'
import ProductFormPage from '../src/pages/ProductFormPage.vue'

const stubPage = defineComponent({ name: 'StubPage', render: () => null })

const template = {
  template_id: 't1',
  name: '标准模板',
  template_type: 'global',
  priority: 0,
  match_rules: {},
  defaults: {
    listing_settings: { delivery_method: 'courier', ship_from_country: 'PL' },
  },
  category_defaults: {},
  field_policies: {},
  manufacturer_profile_id: null,
  responsible_person_profile_id: null,
  safety_info_template_id: null,
  version: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

const profile = {
  profile_id: 'prof-new',
  name: 'Nowy producent',
  address_line: 'ul. Testowa 1',
  postal_city: '00-001 Warszawa',
  country: 'PL',
  email: 'a@b.pl',
  phone: '123',
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

function installApi() {
  const api = {
    listProducts: vi.fn(async () => ({ ok: true, data: { items: [], total: 0 } })),
    createProduct: vi.fn(async () => ({ ok: true, data: { productId: 'p9' } })),
    updateProduct: vi.fn(async () => ({ ok: true, data: null })),
    getProduct: vi.fn(async () => ({ ok: true, data: null })),
    listProfiles: vi.fn(async () => ({ ok: true, data: [] })),
    listTemplates: vi.fn(async () => ({ ok: true, data: [template] })),
    listCategories: vi.fn(async () => ({ ok: true, data: [] })),
    listSafetyInfoTemplates: vi.fn(async () => ({ ok: true, data: [] })),
    createProfile: vi.fn(async () => ({ ok: true, data: profile })),
    createSafetyInfoTemplate: vi.fn(async () => ({ ok: true, data: null })),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('A2 上架设置字段', () => {
  it('渲染固定项下拉（波兰语+中文）并写入枚举 code', async () => {
    const wrapper = mount(ListingSettingsFields, {
      props: { modelValue: null },
      attachTo: document.body,
    })
    const text = wrapper.text()
    expect(text).toContain('配送方式')
    expect(text).toContain('运费价目表')

    const delivery = wrapper.findAllComponents(NSelect)[0]!
    const options = delivery.props('options') as Array<{ label: string; value: string }>
    expect(options.some((item) => item.label.includes('Kurier') && item.value === 'courier')).toBe(true)

    await delivery.vm.$emit('update:value', 'courier')
    const emitted = wrapper.emitted('update:modelValue') as unknown[][]
    expect(emitted.at(-1)?.[0]).toMatchObject({ delivery_method: 'courier' })
    wrapper.unmount()
  })

  it('自定义费率可增删，id 为 ULID', async () => {
    const wrapper = mount(ListingSettingsFields, {
      props: { modelValue: null },
      attachTo: document.body,
    })
    const addButton = wrapper.findAll('button').find((node) => node.text() === '新增费率')
    await addButton!.trigger('click')
    const emitted = wrapper.emitted('update:modelValue') as unknown[][]
    const value = emitted.at(-1)?.[0] as { shipping_rates: Array<{ id: string }> }
    expect(value.shipping_rates).toHaveLength(1)
    expect(value.shipping_rates[0]!.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    wrapper.unmount()
  })
})

describe('A2 内联新建档案', () => {
  it('保存后回传 created 事件与 id', async () => {
    const api = installApi()
    const Host = defineComponent({
      components: { NMessageProvider, QuickCreateProfileModal },
      template: '<NMessageProvider><QuickCreateProfileModal :show="true" kind="manufacturer" /></NMessageProvider>',
    })
    const wrapper = mount(Host, { attachTo: document.body })
    await nextTick()

    const input = document.body.querySelector('input') as HTMLInputElement
    expect(input).toBeTruthy()
    input.value = 'Nowy producent'
    input.dispatchEvent(new Event('input'))
    await nextTick()

    const save = Array.from(document.body.querySelectorAll('button')).find(
      (node) => node.textContent === '保存',
    )
    expect(save).toBeTruthy()
    save!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(api.createProfile).toHaveBeenCalledWith(
      'manufacturer',
      expect.objectContaining({ name: 'Nowy producent' }),
    )
    expect(wrapper.findComponent(QuickCreateProfileModal).emitted('created')?.[0]).toEqual([
      'manufacturer',
      'prof-new',
    ])
    wrapper.unmount()
  })
})

describe('A2 商品页分区与模板默认值', () => {
  async function mountPage() {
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
    await router.push('/products/new')
    await router.isReady()
    const Wrapper = defineComponent({
      components: { NMessageProvider, ProductFormPage },
      template: '<NMessageProvider><ProductFormPage /></NMessageProvider>',
    })
    const wrapper = mount(Wrapper, { global: { plugins: [router, pinia] }, attachTo: document.body })
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    return wrapper
  }

  it('分区顺序含上架设置，且位于图片之后、档案之前', async () => {
    installApi()
    const wrapper = await mountPage()
    const text = wrapper.text()
    const listingIndex = text.indexOf('配送与付款')
    const profileIndex = text.indexOf('档案引用')
    expect(listingIndex).toBeGreaterThan(0)
    expect(profileIndex).toBeGreaterThan(listingIndex)
    wrapper.unmount()
  })

  it('选中模板后把 defaults.listing_settings 写进新建入参', async () => {
    const api = installApi()
    const wrapper = await mountPage()

    const selects = wrapper.findAllComponents(NSelect)
    const templateSelect = selects.find((node) => {
      const options = node.props('options') as Array<{ value: string }> | undefined
      return Array.isArray(options) && options.some((item) => item.value === 't1')
    })
    expect(templateSelect).toBeTruthy()
    await templateSelect!.vm.$emit('update:value', 't1')
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    const save = wrapper.findAll('button').find((node) => node.text() === '保存')
    await save!.trigger('click')
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(api.createProduct).toHaveBeenCalledTimes(1)
    const payload = api.createProduct.mock.calls[0]![0] as { listing_settings: unknown }
    expect(payload.listing_settings).toMatchObject({ delivery_method: 'courier', ship_from_country: 'PL' })
    wrapper.unmount()
  })
})
