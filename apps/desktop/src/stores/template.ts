import { defineStore } from 'pinia'

import type { ProductTemplate } from '@allegro/core'

import type {
  CategorySuggestion,
  TemplateApplyPreviewItem,
  TemplateApplySummary,
  TemplateInput,
  TemplatePatch,
} from '../api'
import { unwrap } from '../util/ipc-result'

export const useTemplateStore = defineStore('template', {
  state: () => ({
    templates: [] as ProductTemplate[],
    detail: null as ProductTemplate | null,
    categories: [] as CategorySuggestion[],
    preview: [] as TemplateApplyPreviewItem[],
    loading: false,
    detailLoading: false,
    previewLoading: false,
    error: '',
  }),
  actions: {
    async load(): Promise<void> {
      this.loading = true
      this.error = ''
      try {
        this.templates = unwrap(await window.allegroAPI.listTemplates())
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
      this.loading = false
    },
    async loadDetail(templateId: string): Promise<void> {
      this.detailLoading = true
      this.error = ''
      try {
        this.detail = unwrap(await window.allegroAPI.getTemplate(templateId))
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
      this.detailLoading = false
    },
    async loadCategories(): Promise<void> {
      try {
        this.categories = unwrap(await window.allegroAPI.listCategories())
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error)
      }
    },
    async create(input: TemplateInput): Promise<ProductTemplate> {
      const created = unwrap(await window.allegroAPI.createTemplate(input))
      await this.load()
      return created
    },
    async update(templateId: string, patch: TemplatePatch): Promise<ProductTemplate> {
      const next = unwrap(await window.allegroAPI.updateTemplate(templateId, patch))
      this.detail = next
      await this.load()
      return next
    },
    async remove(templateId: string): Promise<void> {
      unwrap(await window.allegroAPI.deleteTemplate(templateId))
      this.detail = null
      await this.load()
    },
    async loadPreview(payload: {
      templateId: string
      productIds: string[]
      overwriteExisting: boolean
    }): Promise<void> {
      this.previewLoading = true
      try {
        this.preview = unwrap(await window.allegroAPI.previewTemplateApply(payload))
      } finally {
        this.previewLoading = false
      }
    },
    async apply(payload: {
      templateId: string
      productIds: string[]
      overwriteExisting: boolean
    }): Promise<TemplateApplySummary> {
      const summary = unwrap(await window.allegroAPI.applyTemplate(payload))
      this.preview = []
      return summary
    },
  },
})
