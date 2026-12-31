// @vitest-environment jsdom
// CsvPage 组件测试：注入真实 MobileDb + fake CsvFilePort，
// 验证页面渲染的是仓储判定结果（导出预览/导入行状态），而不是把逻辑再抄一遍。
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MobileDb } from '../src/db/sqlite'
import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import type { CsvFilePort } from '../src/repositories/csvFilePort'
import CsvPage from '../src/pages/CsvPage.vue'
import { useCsvStore } from '../src/stores/csv'
import { installWebSha256 } from '../src/sync/sha256'
import { createReadyDb } from './helpers/nodeDb'
import type { ProductTemplate } from '@allegro/core/web'

const holder = vi.hoisted(() => ({
  db: null as unknown as MobileDb,
  // store 各方法默认参数是 `pluginCsvFilePort`，用委托对象在调用时才取当前注入的假端口。
  port: null as unknown as CsvFilePort,
}))

vi.mock('../src/db/appDb', () => ({ getAppDb: async () => holder.db }))

vi.mock('../src/repositories/csvFilePort', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/repositories/csvFilePort')>()
  const delegate: CsvFilePort = {
    listCsvFiles: () => holder.port.listCsvFiles(),
    readBytes: (fileName) => holder.port.readBytes(fileName),
    writeCsv: (fileName, bytes) => holder.port.writeCsv(fileName, bytes),
    share: (uri, fileName) => holder.port.share(uri, fileName),
  }
  return { ...actual, pluginCsvFilePort: delegate }
})

beforeAll(() => {
  installWebSha256()
})

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

function fakePort(files: Record<string, Uint8Array> = {}): CsvFilePort & {
  shared: string[]
  written: string[]
} {
  const port: CsvFilePort & { shared: string[]; written: string[] } = {
    shared: [],
    written: [],
    async listCsvFiles() {
      return Object.keys(files)
    },
    async readBytes(fileName) {
      const bytes = files[fileName]
      if (!bytes) throw new Error(`File not found: ${fileName}`)
      return bytes
    },
    async writeCsv(fileName, bytes) {
      files[fileName] = bytes
      port.written.push(fileName)
      return `file://cache/${fileName}`
    },
    async share(uri, fileName) {
      port.shared.push(`${fileName} -> ${uri}`)
    },
  }
  return port
}

async function seedProfiles(db: MobileDb): Promise<void> {
  const now = '2026-01-01T00:00:00.000Z'
  await db.run(
    'INSERT OR REPLACE INTO manufacturer_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ['mp_1', 'Producent sp. z o.o.', now, now],
  )
  await db.run(
    'INSERT OR REPLACE INTO responsible_person_profiles (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
    ['rp_1', 'Osoba odpowiedzialna', now, now],
  )
}

/** 建一个能过导出硬门的 ready 商品。 */
async function seedReadyProduct(db: MobileDb, deviceId: string, name = 'Rower miejski'): Promise<string> {
  await seedProfiles(db)
  const created = await createProduct(db, { deviceId, input: { name } })
  await db.run(
    `UPDATE products
     SET gtin = '5901234123457', price_minor = 2599, category_id = NULL, category_path = 'Sport > Rowery',
         safety_info = 'Instrukcja obsługi w opakowaniu.', safety_info_confirmed = 1,
         manufacturer_profile_id = 'mp_1', responsible_person_profile_id = 'rp_1',
         product_status = 'ready'
     WHERE product_id = ?`,
    [created.productId],
  )
  return created.productId
}

/** 建一个模板（导入卡「补空模板」下拉需要非空才渲染）。 */
async function seedTemplate(db: MobileDb): Promise<ProductTemplate> {
  const now = '2026-01-01T00:00:00.000Z'
  await db.run(
    `INSERT INTO product_templates
      (template_id, name, template_type, priority, match_rules, defaults, category_defaults, field_policies,
       manufacturer_profile_id, responsible_person_profile_id, safety_info_template_id, version, created_at, updated_at)
     VALUES ('tpl_t247', '导入补空', 'global', 10, '{}', '{"condition":"new"}', '{}', '{}',
       NULL, NULL, NULL, 1, ?, ?)`,
    [now, now],
  )
  const rows = await db.query('SELECT template_id FROM product_templates WHERE template_id = ?', ['tpl_t247'])
  expect(rows).toHaveLength(1)
  return { template_id: 'tpl_t247' } as ProductTemplate
}

async function flush(): Promise<void> {
  for (let index = 0; index < 8; index += 1) {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function mountPage() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/csv', name: 'csv', component: CsvPage }],
  })
  await router.push('/csv')
  await router.isReady()
  const wrapper = mount(CsvPage, {
    global: { plugins: [pinia, router] },
    attachTo: document.body,
  })
  await flush()
  return { wrapper, store: useCsvStore() }
}

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  const button = wrapper.findAll('button').find((node) => node.text().includes(text))
  expect(button, `缺少按钮：${text}`).toBeTruthy()
  return button!
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('T251 导出区：勾选 ready 商品 → 预览 → 生成并分享', () => {
  it('勾选后出预览并通过计数；点击生成后端口写文件且发起分享', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      const deviceId = (await getIdentity(created.db)).device_id
      await seedReadyProduct(created.db, deviceId)
      // draft 商品不进候选（statuses 只查 ready）
      await createProduct(created.db, { deviceId, input: { name: 'Draft' } })
      holder.port = fakePort()

      const { wrapper, store } = await mountPage()
      expect(store.candidates).toHaveLength(1)
      expect(wrapper.text()).toContain('导出 CSV')

      await wrapper.findAll('input[type="checkbox"]')[0]!.setValue(true)
      await flush()

      expect(store.exportIds).toHaveLength(1)
      expect(store.canExport).toBe(true)
      expect(wrapper.text()).toContain('选中 1')
      expect(wrapper.text()).toContain('通过')

      await buttonByText(wrapper, '生成并分享').trigger('click')
      await flush()

      expect(store.exportResult).toBeTruthy()
      expect(store.exportResult?.exportedCount).toBe(1)
      expect(store.exportResult?.fileName).toMatch(/^allegro_export_\d{8}_\d{4}\.csv$/)
      expect(wrapper.text()).toContain('已导出 1 个商品')
      wrapper.unmount()
    } finally {
      created.close()
    }
  })
})

describe('T252 导入区：解析 → 猜映射 → 预览 → 确认导入', () => {
  const HEADER = 'EXTERNAL_ID,NAME,GTIN,BRAND,PRICE,STOCK,CATEGORY'

  it('解析后套默认映射可预览；确认后成功行落库、错误行出错误清单', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      await getIdentity(created.db)
      const csv = [
        HEADER,
        'A1,Rower X,5901234123457,Fabryka,19.99,3,Sport > Rowery',
        'A2,Rower Y,5901234123458,Fabryka,,3,Sport',
      ].join('\n')
      const port = fakePort({ 'in.csv': utf8(csv) })
      holder.port = port

      const { wrapper, store } = await mountPage()
      expect(store.csvFiles).toEqual(['in.csv'])
      expect(wrapper.text()).toContain('in.csv')

      await buttonByText(wrapper, '解析').trigger('click')
      await flush()

      expect(store.inspect).toBeTruthy()
      expect(store.inspect?.total_rows).toBe(2)
      expect(store.fieldMap.EXTERNAL_ID).toBe('sygnatura')
      expect(store.fieldMap.CATEGORY).toBe('category_path')
      expect(wrapper.text()).toContain('2 行')

      await buttonByText(wrapper, '预览导入').trigger('click')
      await flush()

      expect(store.importPreview).toBeTruthy()
      expect(store.importPreview?.error_count).toBe(1)
      const text = wrapper.text()
      expect(text).toContain('错误 1')
      expect(text).toContain('价格为必填列，不能为空')

      await buttonByText(wrapper, '确认导入').trigger('click')
      await flush()

      expect(store.commitResult).toMatchObject({ created: 1, failed: 1 })
      expect(wrapper.text()).toContain('导入完成：新建 1，跳过 1')

      const rows = await created.db.query('SELECT sygnatura, price_minor FROM products WHERE sygnatura = ?', ['A1'])
      expect(rows).toHaveLength(1)
      expect(Number(rows[0]?.price_minor)).toBe(1999)

      // 错误清单文件已写入缓存目录（用注入前的 port 引用断言写入记录）
      expect(store.errorReport?.fileName).toMatch(/^import_errors_\d{8}_\d{6}\.csv$/)
      expect(port.written.some((name) => name.startsWith('import_errors_'))).toBe(true)
      wrapper.unmount()
    } finally {
      created.close()
    }
  })

  it('套用补空模板下拉可选；历史映射保存后列表出现', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      await seedTemplate(created.db)
      const csv = [HEADER, 'A9,Rower Z,5901234123457,Fabryka,10,1,Sport'].join('\n')
      holder.port = fakePort({ 'm.csv': utf8(csv) })

      const { wrapper, store } = await mountPage()
      await buttonByText(wrapper, '解析').trigger('click')
      await flush()

      // 保存映射
      const nameInput = wrapper.findAll('input').find((node) => node.attributes('placeholder') === '映射名称')
      expect(nameInput).toBeTruthy()
      await nameInput!.setValue('默认列映射')
      await buttonByText(wrapper, '保存映射').trigger('click')
      await flush()

      expect(store.mappings).toHaveLength(1)
      expect(store.mappingNote).toContain('已保存映射「默认列映射」')
      expect(wrapper.text()).toContain('历史映射')
      expect(wrapper.text()).toContain('默认列映射')

      // 模板下拉存在（原生 select，第二个 map-select：列映射行有 7 个 select + 模板 1 个）
      const selects = wrapper.findAll('select')
      const tplSelect = selects[selects.length - 1]
      expect(tplSelect.exists()).toBe(true)
      await tplSelect.setValue('tpl_t247')
      await flush()
      expect(store.applyTemplateId).toBe('tpl_t247')
      wrapper.unmount()
    } finally {
      created.close()
    }
  })
})
