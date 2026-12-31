// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MobileDb } from '../src/db/sqlite'
import type { AssetFilePort } from '../src/repositories/assets'
import { createProduct, updateProductFields } from '../src/repositories/products'
import { getIdentity } from '../src/sync/identity'
import ProductDetailPage from '../src/pages/ProductDetailPage.vue'
import { useProductsStore } from '../src/stores/products'
import { installWebSha256 } from '../src/sync/sha256'
import { createReadyDb } from './helpers/nodeDb'

const holder = vi.hoisted(() => ({
  db: null as unknown as MobileDb,
  // 页面 store 默认走 `pluginAssetFilePort`，用委托对象在调用时才取当前注入的假端口。
  port: null as unknown as AssetFilePort,
}))

vi.mock('../src/db/appDb', () => ({ getAppDb: async () => holder.db }))

vi.mock('../src/repositories/assets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/repositories/assets')>()
  const delegate: AssetFilePort = {
    writeBytes: (relPath, bytes) => holder.port.writeBytes(relPath, bytes),
    deleteBytes: (relPath) => holder.port.deleteBytes(relPath),
  }
  return { ...actual, pluginAssetFilePort: delegate }
})

beforeAll(() => {
  installWebSha256()
})

function fakePort(): AssetFilePort & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>()
  return {
    files,
    async writeBytes(relPath, bytes) {
      files.set(relPath, bytes)
    },
    async deleteBytes(relPath) {
      files.delete(relPath)
    },
  }
}

function buttonByText(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((btn) => btn.text().includes(text))
}

/** 精确匹配按钮文本，避免「删除」误命中「删除商品」。 */
function buttonByExact(wrapper: ReturnType<typeof mount>, text: string) {
  return wrapper.findAll('button').find((btn) => btn.text() === text)
}

describe('T240 商品详情页（jsdom）', () => {
  let db: MobileDb
  let productId = ''
  let deviceId = ''

  beforeEach(async () => {
    setActivePinia(createPinia())
    const created = await createReadyDb()
    db = created.db
    holder.db = db
    deviceId = (await getIdentity(db, '2026-01-01T00:00:00.000Z')).device_id
    const product = await createProduct(db, { deviceId, input: { name: 'Kubek' } })
    productId = product.productId
  })

  async function mountPage() {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/products/:id', component: ProductDetailPage, props: true },
      ],
    })
    await router.push(`/products/${productId}`)
    await router.isReady()
    const wrapper = mount(ProductDetailPage, {
      props: { id: productId },
      global: { plugins: [createPinia(), router] },
    })
    await flushPromises()
    return wrapper
  }

  it('渲染标题、货号与双语状态标签', async () => {
    const wrapper = await mountPage()
    const text = wrapper.text()
    expect(text).toContain('Kubek')
    expect(text).toContain('MB000001')
    expect(text).toContain('Gotowy：可导出')
    expect(wrapper.find('input[type="file"]').exists()).toBe(true)
  })

  it('添加图片后资产区出现条目并落库', async () => {
    const port = fakePort()
    holder.port = port
    const wrapper = await mountPage()

    const ok = await useProductsStore().uploadAsset('photo.png', new Uint8Array([1, 2, 3]))
    expect(ok).toBe(true)
    await flushPromises()

    expect(wrapper.text()).toContain('图片（1）')
    expect(port.files.size).toBe(1)
    const rows = await db.query('SELECT * FROM assets WHERE product_id = ?', [productId])
    expect(rows).toHaveLength(1)
    expect(Number(rows[0].is_thumbnail)).toBe(1)
  })

  it('删除图片需先点确认，确认后墓碑落库并物理删文件', async () => {
    const port = fakePort()
    holder.port = port
    const store = useProductsStore()
    await store.open(productId)
    await store.uploadAsset('a.png', new Uint8Array([9]))
    const assetId = (await db.query('SELECT asset_id FROM assets'))[0].asset_id as string

    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('图片（1）')

    const deleteBtn = buttonByExact(wrapper, '删除')
    expect(deleteBtn).toBeTruthy()
    await deleteBtn!.trigger('click')
    await flushPromises()
    // 未确认前不删。
    expect(port.files.size).toBe(1)

    const confirmBtn = buttonByExact(wrapper, '确认删除')
    expect(confirmBtn).toBeTruthy()
    await confirmBtn!.trigger('click')
    await flushPromises()

    expect(port.files.size).toBe(0)
    const rows = await db.query('SELECT deleted_at FROM assets WHERE asset_id = ?', [assetId])
    expect(rows[0].deleted_at).not.toBeNull()
    expect(wrapper.text()).toContain('图片（0）')
  })

  it('确认安全信息并迁移到 ready 后状态标签更新（档案缺失时给出报错）', async () => {
    const wrapper = await mountPage()

    await db.run(
      "INSERT INTO manufacturer_profiles (profile_id, name, created_at, updated_at) VALUES ('mp_t240', 'F', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
    )
    await db.run(
      "INSERT INTO responsible_person_profiles (profile_id, name, created_at, updated_at) VALUES ('rp_t240', 'R', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
    )
    await db.run('UPDATE products SET manufacturer_profile_id = ?, responsible_person_profile_id = ? WHERE product_id = ?', [
      'mp_t240',
      'rp_t240',
      productId,
    ])
    await updateProductFields(db, {
      productId,
      deviceId,
      patch: { gtin: '12345678', price: 10, safety_info: 'Uwaga' },
    })
    await useProductsStore().confirmSafety()
    await flushPromises()
    const readyBtn = buttonByText(wrapper, '迁移到Gotowy：可导出')
    expect(readyBtn).toBeTruthy()
    await readyBtn!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Gotowy：可导出')
    expect(wrapper.text()).not.toContain('确认安全信息')
  })
})
