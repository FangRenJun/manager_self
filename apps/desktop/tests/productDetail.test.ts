// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import type { ProductDetail } from '../src/api'
import ProductDetailContent from '../src/components/product/ProductDetailContent.vue'
import FieldLabel from '../src/components/common/FieldLabel.vue'

const detail: ProductDetail = {
  product: {
    product_id: 'p1',
    sygnatura: 'A-000001',
    sygnatura_manual_override: false,
    name: 'Zabawka antystresowa',
    category_id: '259497',
    category_path: 'Dziecko - Zabawki',
    offer_product_mode: 'single',
    gtin: null,
    brand: 'bez marki',
    condition: 'new',
    manufacturer_code: null,
    package_condition: null,
    price: 19.99,
    stock: 0,
    description: null,
    description_language: 'polski',
    safety_info: null,
    safety_info_confirmed: false,
    manufacturer_profile_id: null,
    manufacturer_snapshot: null,
    responsible_person_profile_id: null,
    responsible_person_snapshot: null,
    category_params: {},
    product_status: 'draft',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
  },
  assets: [],
  changeLogs: [],
}

describe('FieldLabel', () => {
  it('输出“中文：波兰语”，使用全角冒号', () => {
    const wrapper = mount(FieldLabel, { props: { field: 'name' } })
    expect(wrapper.text()).toBe('标题：Tytuł')
  })

  it('未命中的字段回退原值', () => {
    const wrapper = mount(FieldLabel, { props: { field: 'unknown_field' } })
    expect(wrapper.text()).toBe('unknown_field')
  })
})

describe('ProductDetailContent', () => {
  it('详情 label 均为双语且中文在前', () => {
    const wrapper = mount(ProductDetailContent, { props: { detail } })
    const text = wrapper.text()
    expect(text).toContain('标题：Tytuł')
    expect(text).toContain('价格：Cena')
    expect(text).toContain('商品状态：Status')
    expect(text).toContain('安全信息确认：Potwierdzenie informacji o bezpieczeństwie')
    expect(text).toContain('未确认')
  })
})
