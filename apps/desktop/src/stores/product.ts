import { defineStore } from 'pinia'

import type { ProductCreateInput, ProductStatus } from '@allegro/core'

import type {
  IpcResult,
  ProductDetail,
  ProductListItem,
  ProductListFilter,
  ProductUpdatePatch,
  ValidationIssueView,
} from '../api'
import { toPlainListFilter } from '../util/ipc-payload'

function unwrap<T>(result: IpcResult<T>): T {
  if (result.ok) return result.data
  const error = new Error(result.message) as Error & { code: string; issues?: ValidationIssueView[] }
  error.code = result.code
  error.issues = result.issues
  throw error
}

export const useProductStore = defineStore('product', {
  state: () => ({
    items: [] as ProductListItem[],
    total: 0,
    loading: false,
    error: '',
    filter: { query: '', status: null, categoryId: null } as ProductListFilter,
    detail: null as ProductDetail | null,
    detailLoading: false,
    issues: [] as ValidationIssueView[],
  }),
  actions: {
    async loadList(): Promise<void> {
      this.loading = true
      this.error = ''
      try {
        const data = unwrap(await window.allegroAPI.listProducts(toPlainListFilter(this.filter)))
        this.items = data.items
        this.total = data.total
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
      this.loading = false
    },
    async loadDetail(productId: string): Promise<void> {
      this.detailLoading = true
      this.error = ''
      try {
        this.detail = unwrap(await window.allegroAPI.getProduct(productId))
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
      this.detailLoading = false
    },
    closeDetail(): void {
      this.detail = null
    },
    async create(input: ProductCreateInput, templateId?: string | null): Promise<string> {
      this.issues = []
      try {
        const created = unwrap(await window.allegroAPI.createProduct(input, templateId ?? null))
        await this.loadList()
        return created.productId
      } catch (error) {
        this.issues = (error as { issues?: ValidationIssueView[] }).issues ?? []
        throw error
      }
    },
    async update(productId: string, patch: ProductUpdatePatch): Promise<void> {
      this.issues = []
      try {
        unwrap(await window.allegroAPI.updateProduct(productId, patch))
      } catch (error) {
        this.issues = (error as { issues?: ValidationIssueView[] }).issues ?? []
        throw error
      }
      await Promise.all([this.loadList(), this.loadDetail(productId)])
    },
    async setStatus(productId: string, to: ProductStatus): Promise<void> {
      unwrap(await window.allegroAPI.setStatus(productId, to))
      await Promise.all([this.loadList(), this.loadDetail(productId)])
    },
    async remove(productId: string): Promise<void> {
      unwrap(await window.allegroAPI.deleteProduct(productId))
      this.detail = null
      await this.loadList()
    },
    async restore(productId: string): Promise<void> {
      unwrap(await window.allegroAPI.restoreProduct(productId))
      await Promise.all([this.loadList(), this.loadDetail(productId)])
    },
    async confirmSafety(productId: string): Promise<void> {
      unwrap(await window.allegroAPI.confirmSafetyInfo(productId))
      await this.loadDetail(productId)
    },
    async addAsset(productId: string, file: File, flags: { isAiGenerated: boolean; needsAiWatermark: boolean }): Promise<void> {
      const sourcePath = window.allegroAPI.getPathForFile(file)
      unwrap(await window.allegroAPI.addAsset({ productId, sourcePath, ...flags }))
      await Promise.all([this.loadDetail(productId), this.loadList()])
    },
    async removeAsset(productId: string, assetId: string): Promise<void> {
      unwrap(await window.allegroAPI.removeAsset(assetId))
      await this.loadDetail(productId)
    },
    /** `on_demand` 模式下点击缺图占位，从已配对设备按需拉取该张原图。 */
    async fetchRemoteAsset(productId: string, assetId: string): Promise<void> {
      unwrap(await window.allegroAPI.fetchSyncAsset(assetId))
      await this.loadDetail(productId)
    },
    async reorderAssets(productId: string, orderedAssetIds: string[]): Promise<void> {
      unwrap(await window.allegroAPI.reorderAssets(productId, orderedAssetIds))
      await this.loadDetail(productId)
    },
    async setThumbnail(productId: string, assetId: string): Promise<void> {
      unwrap(await window.allegroAPI.setThumbnail(assetId))
      await this.loadDetail(productId)
    },
    async updateAssetFlags(
      productId: string,
      assetId: string,
      isAiGenerated: boolean,
      needsAiWatermark: boolean,
    ): Promise<void> {
      unwrap(await window.allegroAPI.updateAssetFlags(assetId, isAiGenerated, needsAiWatermark))
      await this.loadDetail(productId)
    },
  },
})
