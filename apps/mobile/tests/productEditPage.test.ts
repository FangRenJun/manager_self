// @vitest-environment jsdom
import { formatFieldLabel } from '@allegro/core/web'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import type { MobileDb } from '../src/db/sqlite'
import ProductEditPage from '../src/pages/ProductEditPage.vue'
import { createReadyDb } from './helpers/nodeDb'

import { beforeAll, describe, expect, it, vi } from 'vitest'

const holder = vi.hoisted(() => ({ db: null as unknown as MobileDb }))
vi.mock('../src/db/appDb', () => ({ getAppDb: async () => holder.db }))

describe('T176 快速编辑页面（jsdom）', () => {
  let productId = ''
  let deviceId = ''

  beforeAll(async () => {
    const created = await createReadyDb()
    holder.db = created.db
    deviceId = (await getIdentity(created.db, '2026-01-01T00:00:00.000Z')).device_id
    const product = await createProduct(created.db, { deviceId, input: { name: 'Kubek' } })
    productId = product.productId
  })

  it('字段标签走 core 的 formatFieldLabel（全角冒号）', async () => {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/products/:id', component: { template: '<div />' } },
      ],
    })
    await router.push(`/products/${productId}`)
    await router.isReady()

    const wrapper = mount(ProductEditPage, {
      props: { id: productId },
      global: { plugins: [createPinia(), router] },
    })
    await flushPromises()

    const label = formatFieldLabel('name')
    expect(label).toContain('：')
    const text = wrapper.text()
    for (const field of ['name', 'price', 'stock', 'brand', 'gtin', 'description']) {
      expect(text).toContain(formatFieldLabel(field))
    }

    const inputs = wrapper.findAll('input')
    await inputs[0].setValue('Kubek termiczny')
    await inputs[1].setValue('123.45')
    await inputs[2].setValue('9')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const logs = (await holder.db.query(
      "SELECT * FROM change_logs WHERE field IN ('name','price','stock') ORDER BY seq",
    )) as Array<Record<string, unknown>>
    expect(logs).toHaveLength(3)
    for (const log of logs) {
      expect(log.source).toBe('mobile')
      expect(log.device_id).toBe(deviceId)
    }
    const priceLog = logs.find((log) => log.field === 'price')
    expect(JSON.parse(String(priceLog?.new_value))).toBe(12345)
  })
})
