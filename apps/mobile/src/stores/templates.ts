import { defineStore } from 'pinia'
import { ref } from 'vue'

import type { ProductTemplate } from '@allegro/core/web'

import { getAppDb } from '../db/appDb'
import {
  applyTemplate,
  createTemplate,
  deleteTemplate,
  getTemplate,
  listTemplates,
  matchTemplateProducts,
  previewTemplateApply,
  updateTemplate,
} from '../repositories/templates'
import type {
  MatchedProduct,
  TemplateApplyPreviewItem,
  TemplateApplySummary,
  TemplateInput,
  TemplatePatch,
} from '../repositories/templates'
import { getIdentity } from '../sync/identity'

export const useTemplatesStore = defineStore('templates', () => {
  const items = ref<ProductTemplate[]>([])
  const current = ref<ProductTemplate | null>(null)
  const matched = ref<MatchedProduct[]>([])
  const previews = ref<TemplateApplyPreviewItem[]>([])
  const summary = ref<TemplateApplySummary | null>(null)
  const loading = ref(false)
  const error = ref('')

  async function load(): Promise<void> {
    loading.value = true
    error.value = ''
    try {
      const db = await getAppDb()
      items.value = await listTemplates(db)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载模板失败'
    } finally {
      loading.value = false
    }
  }

  /** 打开模板详情，并附带按匹配规则筛出的候选商品。 */
  async function open(templateId: string): Promise<void> {
    loading.value = true
    error.value = ''
    summary.value = null
    previews.value = []
    try {
      const db = await getAppDb()
      current.value = await getTemplate(db, templateId)
      matched.value = current.value ? await matchTemplateProducts(db, templateId) : []
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '加载模板详情失败'
      current.value = null
      matched.value = []
    } finally {
      loading.value = false
    }
  }

  async function create(input: TemplateInput): Promise<string | null> {
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      const created = await createTemplate(db, input, identity.device_id)
      await load()
      return created.template_id
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '新建模板失败'
      return null
    }
  }

  async function save(patch: TemplatePatch): Promise<boolean> {
    const templateId = current.value?.template_id
    if (!templateId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await updateTemplate(db, templateId, patch, identity.device_id)
      await open(templateId)
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '保存模板失败'
      return false
    }
  }

  async function remove(): Promise<boolean> {
    const templateId = current.value?.template_id
    if (!templateId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      await deleteTemplate(db, templateId, identity.device_id)
      current.value = null
      matched.value = []
      await load()
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '删除模板失败'
      return false
    }
  }

  /** 预览：对匹配商品（或指定子集）生成逐字段 apply/keep/skip 行，不落库。 */
  async function preview(productIds: string[], overwriteExisting: boolean): Promise<boolean> {
    const templateId = current.value?.template_id
    if (!templateId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      previews.value = await previewTemplateApply(db, { templateId, productIds, overwriteExisting })
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '预览失败'
      previews.value = []
      return false
    }
  }

  /** 执行应用：单事务写库并逐字段记 `change_logs`。 */
  async function apply(productIds: string[], overwriteExisting: boolean): Promise<boolean> {
    const templateId = current.value?.template_id
    if (!templateId) return false
    error.value = ''
    try {
      const db = await getAppDb()
      const identity = await getIdentity(db)
      summary.value = await applyTemplate(db, { templateId, productIds, overwriteExisting }, identity.device_id)
      previews.value = []
      matched.value = await matchTemplateProducts(db, templateId)
      return true
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : '应用模板失败'
      summary.value = null
      return false
    }
  }

  return {
    items,
    current,
    matched,
    previews,
    summary,
    loading,
    error,
    load,
    open,
    create,
    save,
    remove,
    preview,
    apply,
  }
})
