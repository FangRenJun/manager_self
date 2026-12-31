// @vitest-environment jsdom
// 5G 遗留缺口闭合：`PackPage.vue` 此前无组件测试（5F 的桌面 `PackImportPage.vue` 有 T191–T193）。
// 与 `pack.test.ts` 同口径：注入真实 `MobileDb` + fake `PackFilePort`，验证页面渲染的是
// store 导出的判定结果，而不是把判定逻辑再在测试里抄一遍。
import { formatFieldLabel } from '@allegro/core/web'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MobileDb } from '../src/db/sqlite'
import { createProduct } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import { logFieldChange } from '../src/repositories/changeLog'
import { buildMobilePackBytes } from '../src/sync/packExport'
import type { PackFilePort } from '../src/sync/packFilePort'
import PackPage from '../src/pages/PackPage.vue'
import { usePackStore } from '../src/stores/pack'
import { installWebSha256 } from '../src/sync/sha256'
import { createReadyDb } from './helpers/nodeDb'

const holder = vi.hoisted(() => ({
  db: null as unknown as MobileDb,
  // 页面里 store 各方法默认参数是 `pluginPackFilePort`，用委托对象在调用时才取当前注入的假端口。
  port: null as unknown as PackFilePort,
}))

vi.mock('../src/db/appDb', () => ({ getAppDb: async () => holder.db }))

vi.mock('../src/sync/packFilePort', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/sync/packFilePort')>()
  const delegate: PackFilePort = {
    listPackFiles: () => holder.port.listPackFiles(),
    readBytes: (fileName) => holder.port.readBytes(fileName),
    writePack: (fileName, bytes) => holder.port.writePack(fileName, bytes),
    share: (uri, fileName) => holder.port.share(uri, fileName),
  }
  return { ...actual, pluginPackFilePort: delegate }
})

beforeAll(() => {
  installWebSha256()
})

const AFTER_EXPORT = '2099-01-01T00:00:00.000Z'

function fakePort(files: Record<string, Uint8Array> = {}): PackFilePort & {
  shared: string[]
  written: string[]
} {
  const port: PackFilePort & { shared: string[]; written: string[] } = {
    shared: [],
    written: [],
    async listPackFiles() {
      return Object.keys(files)
    },
    async readBytes(fileName) {
      const bytes = files[fileName]
      if (!bytes) throw new Error(`File not found: ${fileName}`)
      return bytes
    },
    async writePack(fileName, bytes) {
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

/** 档案是外键引用目标，商品挂上 profile id 前必须先有行（档案本身不随同步下发）。 */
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

interface SeedOptions {
  productId?: string
  priceMinor?: number
  confirmed?: boolean
}

/** 建一个能过导出硬门的 ready 商品：GTIN/价格/类目路径/安全信息齐全且已人工确认。 */
async function seedReadyProduct(db: MobileDb, deviceId: string, overrides: SeedOptions = {}): Promise<string> {
  await seedProfiles(db)
  const created = await createProduct(db, { deviceId, input: { name: 'Rower miejski' } })
  const productId = overrides.productId ?? created.productId
  if (overrides.productId) {
    await db.run('UPDATE products SET product_id = ? WHERE product_id = ?', [overrides.productId, created.productId])
    await db.run('UPDATE change_logs SET entity_id = ? WHERE entity_id = ?', [overrides.productId, created.productId])
  }
  await db.run(
    `UPDATE products
     SET gtin = '5901234123457', price_minor = ?, category_id = NULL, category_path = 'Sport > Rowery',
         safety_info = 'Instrukcja obsługi w opakowaniu.', safety_info_confirmed = ?,
         manufacturer_profile_id = 'mp_1', responsible_person_profile_id = 'rp_1',
         product_status = 'ready'
     WHERE product_id = ?`,
    [overrides.priceMinor ?? 2599, overrides.confirmed === false ? 0 : 1, productId],
  )
  return productId
}

/** 源库建一个 ready 商品并导出，返回包字节 + 源 product_id（判定「同一商品」靠 product_id）。 */
async function exportSeededPack(
  db: MobileDb,
  deviceId: string,
): Promise<{ bytes: Uint8Array; fileName: string; productId: string }> {
  const productId = await seedReadyProduct(db, deviceId)
  const { bytes } = await buildMobilePackBytes(db, { deviceId, appVersion: '0.1.0' })
  return { bytes, fileName: 'mobile_pack.allegro-pack', productId }
}

/** `flushPromises` 只清微任务；解包链含多层异步，需要再让出若干个宏任务 tick。 */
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
    routes: [
      { path: '/pack', name: 'pack', component: PackPage },
      { path: '/sync/conflicts', name: 'sync-conflicts', component: { template: '<div />' } },
    ],
  })
  await router.push('/pack')
  await router.isReady()
  const wrapper = mount(PackPage, {
    global: { plugins: [pinia, router] },
    attachTo: document.body,
  })
  await flush()
  return { wrapper, store: usePackStore(), router }
}

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  const button = wrapper.findAll('button').find((node) => node.text().includes(text))
  expect(button, `缺少按钮：${text}`).toBeTruthy()
  return button!
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('T206 导出区渲染与硬门阻断', () => {
  it('有 ready 商品时可导出；未确认安全信息则阻断并禁用按钮', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      const deviceId = (await getIdentity(created.db)).device_id
      await seedReadyProduct(created.db, deviceId)
      holder.port = fakePort()

      const { wrapper, store } = await mountPage()
      expect(store.exportPreview?.ok).toBe(true)
      const text = wrapper.text()
      expect(text).toContain('导出离线包')
      expect(text).toContain('候选 1')
      expect(text).toContain('可导出 1')
      // 口径声明：移动端只导元数据
      expect(text).toContain('includes_assets=false')
      expect(buttonByText(wrapper, '生成并分享').attributes('disabled')).toBeUndefined()

      // 关掉人工确认 → 重新校验后被阻断
      await created.db.run('UPDATE products SET safety_info_confirmed = 0')
      await buttonByText(wrapper, '重新校验').trigger('click')
      await flush()

      expect(store.canExport).toBe(false)
      expect(store.blockedCount).toBe(1)
      expect(wrapper.text()).toContain('无法生成离线包')
      expect(wrapper.text()).toContain('MB000001')
      expect(buttonByText(wrapper, '生成并分享').attributes('disabled')).toBeDefined()
      wrapper.unmount()
    } finally {
      created.close()
    }
  })

  it('没有可导出商品时给出空态提示', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      holder.port = fakePort()
      const { wrapper, store } = await mountPage()
      expect(store.exportPreview?.candidate_count).toBe(0)
      expect(wrapper.text()).toContain('没有可导出的商品')
      wrapper.unmount()
    } finally {
      created.close()
    }
  })
})

describe('T207 导入预览只读渲染', () => {
  it('列缓存目录 → 预览：判定 create，展示计数与补档案警告，且不写库', async () => {
    const source = await createReadyDb()
    const target = await createReadyDb()
    try {
      const sourceDevice = (await getIdentity(source.db)).device_id
      const { bytes, fileName } = await exportSeededPack(source.db, sourceDevice)
      holder.db = target.db
      holder.port = fakePort({ [fileName]: bytes })

      const { wrapper, store } = await mountPage()
      expect(store.files).toEqual([fileName])
      expect(wrapper.text()).toContain(fileName)

      await buttonByText(wrapper, '预览').trigger('click')
      await flush()

      expect(store.canImport).toBe(true)
      const text = wrapper.text()
      expect(text).toContain('新建 1')
      expect(text).toContain('MB000001')
      expect(text).toContain('将按 id 新建')
      expect(text).toContain(sourceDevice)
      // 字段标签走 core 双语口径（波兰语：中文），全角冒号
      expect(formatFieldLabel('price')).toContain('：')
      expect(wrapper.html()).toContain(formatFieldLabel('price'))

      // 只读：预览阶段不写库
      expect(await target.db.query('SELECT * FROM products')).toHaveLength(0)
      expect(await target.db.query('SELECT * FROM change_logs')).toHaveLength(0)
      expect(await target.db.query('SELECT * FROM conflict_logs')).toHaveLength(0)
      wrapper.unmount()
    } finally {
      source.close()
      target.close()
    }
  })

  it('缓存目录为空时给出导入空态提示', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      holder.port = fakePort()
      const { wrapper } = await mountPage()
      expect(wrapper.text()).toContain('缓存目录内没有离线包')
      wrapper.unmount()
    } finally {
      created.close()
    }
  })
})

describe('T208 应用导入：结果渲染与幂等重预览', () => {
  it('确认后落库，落盘图片恒为 0，未冲突时提示同步未被阻塞', async () => {
    const source = await createReadyDb()
    const target = await createReadyDb()
    try {
      const sourceDevice = (await getIdentity(source.db)).device_id
      const { bytes, fileName } = await exportSeededPack(source.db, sourceDevice)
      holder.db = target.db
      holder.port = fakePort({ [fileName]: bytes })

      const { wrapper, store } = await mountPage()
      await buttonByText(wrapper, '预览').trigger('click')
      await flush()
      await buttonByText(wrapper, '确认导入').trigger('click')
      await flush()

      expect(store.result).toBeTruthy()
      expect(store.result?.written_asset_files).toBe(0)
      expect(store.result?.blocked).toBe(false)
      expect(store.result!.applied_fields).toBeGreaterThan(0)

      const text = wrapper.text()
      expect(text).toContain('导入结果')
      expect(text).toContain('落盘图片 0')
      expect(text).toContain('导入完成，同步未被阻塞')

      // 落库真实发生
      const products = await target.db.query('SELECT * FROM products')
      expect(products).toHaveLength(1)
      expect(products[0]).toMatchObject({ sygnatura: 'MB000001', price_minor: 2599, safety_info_confirmed: 1 })
      const logs = await target.db.query('SELECT source FROM change_logs')
      expect((logs as Array<Record<string, unknown>>).every((log) => log.source === 'pack')).toBe(true)

      // 应用后立即重预览同一包 → 应全变跳过（幂等）
      expect(store.preview?.counts).toMatchObject({ create: 0, update: 0, conflict: 0, skip: 1 })
      wrapper.unmount()
    } finally {
      source.close()
      target.close()
    }
  })

  it('本地在包导出后又改过同一字段 → 预览判冲突、给冲突页入口', async () => {
    const source = await createReadyDb()
    const target = await createReadyDb()
    try {
      const sourceDevice = (await getIdentity(source.db)).device_id
      const { bytes, fileName, productId } = await exportSeededPack(source.db, sourceDevice)

      // 目标库建同一个 product_id，价格不同，且在包导出之后本机又改过 price
      const targetDevice = (await getIdentity(target.db)).device_id
      await seedReadyProduct(target.db, targetDevice, { productId, priceMinor: 1000 })
      await logFieldChange(target.db, {
        entity_type: 'product',
        entity_id: productId,
        field: 'price',
        action: 'update',
        old_value: 2000,
        new_value: 1000,
        device_id: targetDevice,
        source: 'mobile',
        changed_at: AFTER_EXPORT,
      })

      holder.db = target.db
      holder.port = fakePort({ [fileName]: bytes })

      const { wrapper, store } = await mountPage()
      await buttonByText(wrapper, '预览').trigger('click')
      await flush()

      expect(store.hasConflicts).toBe(true)
      expect(wrapper.text()).toContain('存在字段级冲突')
      expect(wrapper.find('a[href="/sync/conflicts"]').exists()).toBe(true)
      wrapper.unmount()
    } finally {
      source.close()
      target.close()
    }
  })
})

describe('T209 导出并分享：写缓存目录后交系统分享', () => {
  it('点击生成并分享 → 端口写入一个包并发起一次分享，页面回显结果', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      const deviceId = (await getIdentity(created.db)).device_id
      await seedReadyProduct(created.db, deviceId)
      const port = fakePort()
      holder.port = port

      const { wrapper, store } = await mountPage()
      await buttonByText(wrapper, '生成并分享').trigger('click')
      await flush()

      expect(store.exportResult).toBeTruthy()
      expect(store.exportResult?.product_count).toBe(1)
      expect(store.exportResult?.shared).toBe(true)
      expect(port.written).toHaveLength(1)
      expect(port.shared).toHaveLength(1)
      expect(port.shared[0]).toContain(port.written[0] ?? '')

      const text = wrapper.text()
      expect(text).toContain('sha256：')
      expect(text).toContain('已交系统分享')
      wrapper.unmount()
    } finally {
      created.close()
    }
  })

  it('端口分享失败时错误进 store.error，不留假结果', async () => {
    const created = await createReadyDb()
    holder.db = created.db
    try {
      const deviceId = (await getIdentity(created.db)).device_id
      await seedReadyProduct(created.db, deviceId)
      const port = fakePort()
      port.share = async () => {
        throw new Error('用户取消分享')
      }
      holder.port = port

      const { wrapper, store } = await mountPage()
      await buttonByText(wrapper, '生成并分享').trigger('click')
      await flush()

      expect(store.exportResult).toBeNull()
      expect(store.error).toContain('用户取消分享')
      expect(wrapper.text()).toContain('用户取消分享')
      wrapper.unmount()
    } finally {
      created.close()
    }
  })
})
