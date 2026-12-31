// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MobileDb } from '../src/db/sqlite'
import { createTemplate } from '../src/repositories/templates'
import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import TemplateDetailPage from '../src/pages/TemplateDetailPage.vue'
import TemplatesPage from '../src/pages/TemplatesPage.vue'
import { useTemplatesStore } from '../src/stores/templates'
import { createReadyDb } from './helpers/nodeDb'

const holder = vi.hoisted(() => ({ db: null as unknown as MobileDb }))

vi.mock('../src/db/appDb', () => ({ getAppDb: async () => holder.db }))

const NOW = '2026-03-10T08:00:00.000Z'

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((btn) => btn.text().includes(text))
}

async function seed(): Promise<string> {
  const created = await createReadyDb()
  holder.db = created.db
  const identity = await getIdentity(created.db, NOW)
  const template = await createTemplate(
    created.db,
    {
      name: '运动装备模板',
      template_type: 'global',
      priority: 3,
      match_rules: { brand: ['Merida'] },
      defaults: { brand: 'Merida', stock: 5 },
      category_defaults: {},
      field_policies: { brand: 'default_value', stock: 'default_value' },
      manufacturer_profile_id: null,
      responsible_person_profile_id: null,
      safety_info_template_id: null,
    },
    identity.device_id,
    NOW,
  )
  await createProduct(created.db, { deviceId: identity.device_id, input: { name: 'Rower A', brand: 'Merida' } })
  await createProduct(created.db, { deviceId: identity.device_id, input: { name: 'Rower B', brand: 'Kross' } })
  return template.template_id
}

describe('T243 模板页面（jsdom）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('列表页按类型权重排序并渲染双语类型标签', async () => {
    await seed()
    const identity = await getIdentity(holder.db, NOW)
    await createTemplate(
      holder.db,
      {
        name: '厂家模板',
        template_type: 'manufacturer',
        priority: 0,
        match_rules: {},
        defaults: {},
        category_defaults: {},
        field_policies: {},
        manufacturer_profile_id: null,
        responsible_person_profile_id: null,
        safety_info_template_id: null,
      },
      identity.device_id,
      NOW,
    )

    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: TemplatesPage }] })
    const wrapper = mount(TemplatesPage, { global: { plugins: [createPinia(), router] } })
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('运动装备模板')
    expect(text).toContain('厂家模板')
    expect(text).toContain('Producent：制造商')
    expect(text).toContain('Globalny：全局')
    // manufacturer 权重高于 global，应排在前面
    expect(text.indexOf('厂家模板')).toBeLessThan(text.indexOf('运动装备模板'))
  })

  it('详情页渲染默认值/策略与匹配数，预览后可执行应用并显示汇总', async () => {
    const templateId = await seed()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/templates', component: { template: '<div />' } },
        { path: '/templates/:id', component: TemplateDetailPage, props: true },
      ],
    })
    await router.push(`/templates/${templateId}`)
    await router.isReady()
    const wrapper = mount(TemplateDetailPage, {
      props: { id: templateId },
      global: { plugins: [createPinia(), router] },
    })
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('运动装备模板')
    expect(text).toContain('版本 v1')
    expect(text).toContain('Wartość domyślna：默认值')
    expect(text).toContain('匹配 1 个')

    await wrapper.find('input[type="checkbox"]').setValue(true)

    const previewBtn = buttonByText(wrapper, '预览效果')
    expect(previewBtn).toBeTruthy()
    await previewBtn!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('共 1 个商品、2 处字段将写入')

    const applyBtn = buttonByText(wrapper, '执行应用')
    expect(applyBtn).toBeTruthy()
    await applyBtn!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('已应用：商品 1 个 / 字段 2 处')

    const rows = await holder.db.query('SELECT brand, stock FROM products WHERE name = ?', ['Rower A'])
    expect(String(rows[0].brand)).toBe('Merida')
    expect(Number(rows[0].stock)).toBe(5)
  })

  it('删除模板需确认；确认后列表与库内记录移除', async () => {
    const templateId = await seed()
    const store = useTemplatesStore()
    await store.open(templateId)

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/templates', component: { template: '<div />' } },
        { path: '/templates/:id', component: TemplateDetailPage, props: true },
      ],
    })
    const wrapper = mount(TemplateDetailPage, {
      props: { id: templateId },
      global: { plugins: [createPinia(), router] },
    })
    await flushPromises()

    const deleteBtn = buttonByText(wrapper, '删除模板')
    expect(deleteBtn).toBeTruthy()
    await deleteBtn!.trigger('click')
    await flushPromises()
    // 未确认前不删
    expect(await (await import('../src/repositories/templates')).getTemplate(holder.db, templateId)).not.toBeNull()

    const confirmBtn = buttonByText(wrapper, '确认删除')
    expect(confirmBtn).toBeTruthy()
    await confirmBtn!.trigger('click')
    await flushPromises()
    expect(await (await import('../src/repositories/templates')).getTemplate(holder.db, templateId)).toBeNull()
  })
})
