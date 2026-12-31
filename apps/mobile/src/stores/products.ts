import { defineStore } from 'pinia'
import { ref } from 'vue'

import type { Product, ProductCreateInput } from '@allegro/core/web'

import { getAppDb } from '../db/appDb'
import { addAsset, pluginAssetFilePort, removeAsset } from '../repositories/assets'
import type { AssetFilePort } from '../repositories/assets'
import {
  confirmSafetyInfo,
  createProduct,
  getProductDetail,
  listProducts,
  restoreProduct,
  setStatus,
  softDeleteProduct,
  updateProductFields,
} from '../repositories/products'
import type { ProductDetail, ProductListItem, QuickEditField } from '../repositories/products'
import { getIdentity } from '../sync/identity'

export const useProductsStore = defineStore('products', () => {
  const items = ref<ProductListItem[]>([])
  const detail = ref<ProductDetail | null>(null)
  const query = ref('')
  const statusFilter = ref<Product['product_status'] | null>(null)
  const loading = ref(false)
  const error = ref('')

  async function load(): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      const db = await getAppDb()
      items.value = await listProducts(db, { query: query.value, status: statusFilter.value })
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载商品失败'
    } finally {
      loading.value = false
    }
  }

  async function open(productId: string): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      const db = await getAppDb()
      detail.value = await getProductDetail(db, productId)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载详情失败'
    } finally {
      loading.value = false
    }
  }

  /** 刷新当前详情（图片增删、状态迁移后回到页面时调用）。 */
  async function refresh(): Promise<void> {
    const productId = detail.value?.product.product_id
    if (productId) await open(productId)
  }

  /** 快速编辑：写 `products` + 逐字段 `change_logs`（`source='mobile'`）。 */
  async function save(patch: Partial<Record<QuickEditField, unknown>>): Promise<boolean> {
    const productId = detail.value?.product.product_id
    if (!productId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      const result = await updateProductFields(db, { productId, deviceId: identity.device_id, patch })
      detail.value = await getProductDetail(db, productId)
      items.value = await listProducts(db, { query: query.value, status: statusFilter.value })
      return result.updatedFields.length > 0
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '保存失败'
      return false
    }
  }

  /** 完整新建：除 `name` 外全部字段可选，校验走 core `validateProductCreateInput`。 */
  async function create(input: ProductCreateInput): Promise<string | null> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      const created = await createProduct(db, { deviceId: identity.device_id, input })
      items.value = await listProducts(db, { query: query.value, status: statusFilter.value })
      return created.productId
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '新建失败'
      return null
    }
  }

  async function transition(to: Product['product_status']): Promise<boolean> {
    const productId = detail.value?.product.product_id
    if (!productId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await setStatus(db, { productId, deviceId: identity.device_id, to })
      await refresh()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '状态迁移失败'
      return false
    }
  }

  async function confirmSafety(): Promise<boolean> {
    const productId = detail.value?.product.product_id
    if (!productId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await confirmSafetyInfo(db, { productId, deviceId: identity.device_id })
      await refresh()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '确认失败'
      return false
    }
  }

  async function remove(): Promise<boolean> {
    const productId = detail.value?.product.product_id
    if (!productId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await softDeleteProduct(db, { productId, deviceId: identity.device_id })
      detail.value = null
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '删除失败'
      return false
    }
  }

  async function restore(): Promise<boolean> {
    const productId = detail.value?.product.product_id
    if (!productId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await restoreProduct(db, { productId, deviceId: identity.device_id })
      await refresh()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '恢复失败'
      return false
    }
  }

  async function uploadAsset(
    fileName: string,
    bytes: Uint8Array,
    port: AssetFilePort = pluginAssetFilePort,
  ): Promise<boolean> {
    const productId = detail.value?.product.product_id
    if (!productId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await addAsset(db, port, { productId, deviceId: identity.device_id, fileName, bytes })
      await refresh()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '图片保存失败'
      return false
    }
  }

  async function deleteAsset(assetId: string, port: AssetFilePort = pluginAssetFilePort): Promise<boolean> {
    const productId = detail.value?.product.product_id
    if (!productId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await removeAsset(db, port, { assetId, deviceId: identity.device_id })
      await refresh()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '图片删除失败'
      return false
    }
  }

  return {
    items,
    detail,
    query,
    statusFilter,
    loading,
    error,
    load,
    open,
    refresh,
    save,
    create,
    transition,
    confirmSafety,
    remove,
    restore,
    uploadAsset,
    deleteAsset,
  }
})
