// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MobileDb } from '../src/db/sqlite'
import CatalogPage from '../src/pages/CatalogPage.vue'
import { createProfile, createSafetyTemplate } from '../src/repositories/profiles'
import { getIdentity } from '../src/sync/identity'
import { createReadyDb } from './helpers/nodeDb'

const holder = vi.hoisted(() => ({ db: null as unknown as MobileDb }))

vi.mock('../src/db/appDb', () => ({ getAppDb: async () => holder.db }))

const NOW = '2026-03-10T08:00:00.000Z'

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((btn) => btn.text().includes(text))
}

function buttonsByExact(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').filter((btn) => btn.text() === text)
}

async function seed(): Promise<void> {
  const created = await createReadyDb()
  holder.db = created.db
  const identity = await getIdentity(created.db, NOW)
  await createProfile(
    created.db,
    'manufacturer',
    { name: 'Fabryka Stara', address_line: 'Ul. Kolarska 1', postal_city: '30-001 Kraków', country: 'PL', email: '', phone: '' },
    identity.device_id,
    NOW,
  )
  await createProfile(
    created.db,
    'responsible',
    { name: 'Osoba Odpowiedzialna', address_line: '', postal_city: '', country: 'PL', email: '', phone: '' },
    identity.device_id,
    NOW,
  )
  await createSafetyTemplate(
    created.db,
    { name: 'Bezpieczenstwo Ogolne', category_scope: null, content_pl: 'Ostrzezenie: ostre krawedzie', requires_manual_confirm: true },
    identity.device_id,
    NOW,
  )
}

async function mountPage() {
  const wrapper = mount(CatalogPage, { global: { plugins: [createPinia()] } })
  await flushPromises()
  return wrapper
}

describe('T245 档案库页面（jsdom）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('三个分区渲染已有档案与安全模板', async () => {
    await seed()
    const wrapper = await mountPage()
    const text = wrapper.text()
    expect(text).toContain('制造商档案（1）')
    expect(text).toContain('Fabryka Stara')
    expect(text).toContain('负责人档案（1）')
    expect(text).toContain('Osoba Odpowiedzialna')
    expect(text).toContain('安全信息模板（1）')
    expect(text).toContain('需人工确认')
  })

  it('新增制造商：保存后落库并出现在列表', async () => {
    await seed()
    const wrapper = await mountPage()

    // 第一个「新增」按钮属于制造商分区
    const addBtn = buttonByText(wrapper, '新增')
    expect(addBtn).toBeTruthy()
    await addBtn!.trigger('click')
    await flushPromises()

    await wrapper.find('input[placeholder="例如：Fabryka Rowerów"]').setValue('Nowy Producent')
    const saveBtn = buttonByText(wrapper, '保存')
    expect(saveBtn).toBeTruthy()
    await saveBtn!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Nowy Producent')
    expect(wrapper.text()).toContain('制造商档案（2）')
    const rows = await holder.db.query('SELECT profile_id FROM manufacturer_profiles')
    expect(rows).toHaveLength(2)
  })

  it('编辑制造商：表单回填并可保存变更', async () => {
    await seed()
    const wrapper = await mountPage()

    const editBtn = buttonsByExact(wrapper, '编辑')[0]
    expect(editBtn).toBeTruthy()
    await editBtn!.trigger('click')
    await flushPromises()

    const nameInput = wrapper.find('input[placeholder="例如：Fabryka Rowerów"]')
    expect((nameInput.element as HTMLInputElement).value).toBe('Fabryka Stara')
    await nameInput.setValue('Fabryka Zmieniona')
    await buttonByText(wrapper, '保存')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Fabryka Zmieniona')
    const rows = await holder.db.query('SELECT name FROM manufacturer_profiles')
    expect(String(rows[0].name)).toBe('Fabryka Zmieniona')
  })

  it('删除安全模板需两段式确认；确认后库内移除', async () => {
    await seed()
    const wrapper = await mountPage()

    // 三个分区各有一个「删除」，第三个属于安全模板行
    const deleteBtn = buttonsByExact(wrapper, '删除')[2]
    expect(deleteBtn).toBeTruthy()
    await deleteBtn!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('确认删除？')
    expect(await holder.db.query('SELECT template_id FROM safety_info_templates')).toHaveLength(1)

    const confirmBtn = buttonByText(wrapper, '确认删除')
    expect(confirmBtn).toBeTruthy()
    await confirmBtn!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('安全信息模板（0）')
    expect(await holder.db.query('SELECT template_id FROM safety_info_templates')).toHaveLength(0)
  })
})
