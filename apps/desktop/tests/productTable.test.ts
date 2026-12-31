// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ProductListItem } from '../src/api'
import ProductTable from '../src/components/product/ProductTable.vue'
import { COLUMN_WIDTHS_STORAGE_KEY, DEFAULT_COLUMN_WIDTHS } from '../src/util/column-widths'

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

function fakeRect(width: number): DOMRect {
  return {
    width,
    height: 40,
    top: 0,
    left: 0,
    right: width,
    bottom: 40,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect
}

function storedWidths(): Record<string, number> {
  const raw = localStorage.getItem(COLUMN_WIDTHS_STORAGE_KEY)
  return raw ? (JSON.parse(raw) as Record<string, number>) : {}
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('ProductTable 表头与固定列', () => {
  it('表头为两行：中文全角冒号在上，波兰语在下', () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    const th = wrapper.find('th[data-col-key="sygnatura"]')
    expect(th.text()).toContain('卖家自定义货号：')
    expect(th.text()).toContain('Sygnatura')
    const title = th.find('.n-data-table-th__title')
    expect(title.findAll('span').length).toBeGreaterThanOrEqual(2)
    wrapper.unmount()
  })

  it('sygnatura 与 name 列左固定', () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    expect(wrapper.find('th[data-col-key="sygnatura"]').attributes('style')).toContain('left: 0px')
    expect(wrapper.find('th[data-col-key="name"]').attributes('style')).toContain('left:')
    wrapper.unmount()
  })
})

describe('ProductTable 列宽拖拽（NDataTable 自带 resizable）', () => {
  it('每个列头都有拖拽手柄', () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    const handles = wrapper.findAll('[data-data-table-resizable]')
    expect(handles).toHaveLength(Object.keys(DEFAULT_COLUMN_WIDTHS).length)
    wrapper.unmount()
  })

  it('拖拽后列宽写入 localStorage 并立即生效', async () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    const th = wrapper.find('th[data-col-key="sygnatura"]')
    th.element.getBoundingClientRect = () => fakeRect(DEFAULT_COLUMN_WIDTHS.sygnatura)

    await th.find('[data-data-table-resizable]').trigger('mousedown', { clientX: 100 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 140 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await wrapper.vm.$nextTick()

    const expected = DEFAULT_COLUMN_WIDTHS.sygnatura + 40
    expect(storedWidths().sygnatura).toBe(expected)
    expect(wrapper.find('th[data-col-key="sygnatura"]').attributes('style')).toContain(`width: ${expected}px`)
    wrapper.unmount()

    // 重新挂载（等价于刷新/重开）后沿用持久化宽度
    const remounted = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    expect(remounted.find('th[data-col-key="sygnatura"]').attributes('style')).toContain(`width: ${expected}px`)
    remounted.unmount()
  })

  it('拖拽宽度收敛到 80–800 之间', async () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    const th = wrapper.find('th[data-col-key="brand"]')
    th.element.getBoundingClientRect = () => fakeRect(DEFAULT_COLUMN_WIDTHS.brand)

    await th.find('[data-data-table-resizable]').trigger('mousedown', { clientX: 100 })
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 1100 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await wrapper.vm.$nextTick()

    expect(storedWidths().brand).toBe(800)
    wrapper.unmount()
  })
})

describe('ProductTable 行点击与时间列（T230–T231）', () => {
  it('勾选多选框不触发 select，点击普通单元格仍触发（T230）', async () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    const checkbox = wrapper.find('tbody td[data-col-key="__n_selection__"] .n-checkbox')
    expect(checkbox.exists()).toBe(true)
    await checkbox.trigger('click')
    expect(wrapper.emitted('select')).toBeUndefined()

    await wrapper.find('tbody td[data-col-key="sygnatura"]').trigger('click')
    const events = wrapper.emitted('select')
    expect(events).toHaveLength(1)
    expect((events?.[0]?.[0] as ProductListItem).product_id).toBe('p1')
    wrapper.unmount()
  })

  it('updated_at 列以 YYYY-MM-DD HH:mm:ss 展示（T231）', () => {
    const wrapper = mount(ProductTable, { props: { items: [item] }, attachTo: document.body })
    const td = wrapper.find('tbody td[data-col-key="updated_at"]')
    expect(td.text()).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
    wrapper.unmount()
  })
})
