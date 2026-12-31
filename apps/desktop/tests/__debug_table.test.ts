// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import type { ProductListItem } from '../src/api'
import ProductTable from '../src/components/product/ProductTable.vue'

const item: ProductListItem = {
  product_id: 'p1',
  sygnatura: 'DEV-000001',
  name: 'Zabawka antystresowa',
  brand: 'bez marki',
  category_path: null,
  product_status: 'draft',
  price: 12.34,
  stock: 3,
  description_excerpt: 'opis',
  updated_at: '2026-01-01T00:00:00.000Z',
  deleted_at: null,
}

describe('debug', () => {
  it('dump tbody', () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    const row = wrapper.find('tbody tr')
    console.log('ROW_ATTRS:', row.attributes().class)
    console.log('FIRST_TD:', wrapper.find('tbody td').attributes(), wrapper.find('tbody td').html())
    console.log('CHECKBOX:', wrapper.find('tbody .n-checkbox').exists(), wrapper.find('tbody input[type="checkbox"]').exists())
    expect(true).toBe(true)
    wrapper.unmount()
  })
})
