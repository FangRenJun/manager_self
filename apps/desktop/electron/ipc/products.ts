import { ipcMain } from 'electron'

import type { DatabaseHandle } from '../db/connection'
import type { ProductCreateInput, ProductStatus } from '@allegro/core'
import { getProductDetail, listProductCategories, listProducts } from '../services/productService'
import {
  confirmSafetyInfo,
  createProduct,
  restoreProduct,
  setStatus,
  softDeleteProduct,
  updateProduct,
} from '../services/productWriteService'
import type { ProductUpdatePatch } from '../services/productWriteService'
import type { ProductListFilter } from '../services/types'
import { DESKTOP_DEVICE_ID } from './device'
import { wrap, wrapAsync } from './result'

export function registerProductIpc(getDb: () => DatabaseHandle): void {
  ipcMain.handle('products:list', (_event, filter?: ProductListFilter) =>
    wrap(() => listProducts(getDb().db, filter ?? {})),
  )

  ipcMain.handle('products:get', (_event, payload?: { productId?: string }) =>
    wrap(() => getProductDetail(getDb().db, String(payload?.productId ?? ''))),
  )

  ipcMain.handle('products:create', (_event, payload: { input: ProductCreateInput; templateId?: string | null }) =>
    wrapAsync(() => createProduct(getDb().db, payload.input, DESKTOP_DEVICE_ID, { templateId: payload.templateId ?? null })),
  )

  ipcMain.handle('products:categories', () => wrap(() => listProductCategories(getDb().db)))

  ipcMain.handle(
    'products:update',
    (_event, payload: { productId: string; patch: ProductUpdatePatch }) =>
      wrapAsync(async () => updateProduct(getDb().db, payload.productId, payload.patch, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle('products:setStatus', (_event, payload: { productId: string; to: ProductStatus }) =>
    wrap(() => setStatus(getDb().db, payload.productId, payload.to, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle('products:delete', (_event, payload: { productId: string }) =>
    wrap(() => softDeleteProduct(getDb().db, payload.productId, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle('products:restore', (_event, payload: { productId: string }) =>
    wrap(() => restoreProduct(getDb().db, payload.productId, DESKTOP_DEVICE_ID)),
  )

  ipcMain.handle('products:confirmSafetyInfo', (_event, payload: { productId: string }) =>
    wrap(() => confirmSafetyInfo(getDb().db, payload.productId, DESKTOP_DEVICE_ID)),
  )
}
