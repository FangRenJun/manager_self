// @vitest-environment jsdom
import { mount, DOMWrapper } from '@vue/test-utils'
import { NMessageProvider } from 'naive-ui'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { describe, expect, it, vi } from 'vitest'

import type { TemplateApplyPreviewItem } from '../src/api'
import TemplateApplyModal from '../src/components/product/TemplateApplyModal.vue'

const template = {
  template_id: 't1',
  name: 'Zabawki globalny',
  template_type: 'global' as const,
  priority: 10,
  match_rules: {},
  defaults: { brand: 'bez marki' },
  category_defaults: {},
  field_policies: { brand: 'default_value' },
  manufacturer_profile_id: null,
  responsible_person_profile_id: null,
  safety_info_template_id: null,
  version: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

function preview(apply: boolean): TemplateApplyPreviewItem[] {
  return [
    {
      productId: 'p1',
      sygnatura: 'S-1',
      name: 'Produkt',
      applyCount: apply ? 1 : 0,
      changes: [
        {
          field: 'brand',
          policy: 'default_value',
          currentValue: apply ? 'Istniejąca' : 'Istniejąca',
          templateValue: 'bez marki',
          action: apply ? 'apply' : 'keep',
          reason: apply ? undefined : '保留（非空）',
        },
      ],
    },
  ]
}

function installApi() {
  const api = {
    listTemplates: vi.fn(async () => ({ ok: true, data: [template] })),
    previewTemplateApply: vi.fn(async (payload: { overwriteExisting: boolean }) => ({
      ok: true,
      data: preview(payload.overwriteExisting),
    })),
    applyTemplate: vi.fn(async () => ({ ok: true, data: { appliedProducts: 1, appliedFields: 1, skippedProducts: 0 } })),
  }
  ;(window as unknown as { allegroAPI: unknown }).allegroAPI = api
  return api
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function mountModal() {
  const pinia = createPinia()
  setActivePinia(pinia)
  const Wrapper = defineComponent({
    components: { NMessageProvider, TemplateApplyModal },
    template:
      '<NMessageProvider><TemplateApplyModal :show="true" :product-ids="[\'p1\']" @applied="applied = true" /></NMessageProvider>',
    data: () => ({ applied: false }),
  })
  return mount(Wrapper, { global: { plugins: [pinia] }, attachTo: document.body })
}

describe('批量应用模板预览', () => {
  it('打开即选中首个模板并预览，非空字段显示“保留（非空）”', async () => {
    const api = installApi()
    const wrapper = mountModal()
    await flush()

    expect(api.listTemplates).toHaveBeenCalled()
    expect(api.previewTemplateApply).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: 't1', productIds: ['p1'], overwriteExisting: false }),
    )
    expect(document.body.textContent).toContain('保留（非空）')
    expect(document.body.textContent).toContain('品牌')
    wrapper.unmount()
  })

  it('打开 overwrite_existing 后重新预览为“应用”，并可提交写入', async () => {
    const api = installApi()
    const wrapper = mountModal()
    await flush()

    const switchEl = document.querySelector('.n-switch')
    expect(switchEl).not.toBeNull()
    await new DOMWrapper(switchEl as Element).trigger('click')
    await flush()
    expect(api.previewTemplateApply).toHaveBeenLastCalledWith(
      expect.objectContaining({ overwriteExisting: true }),
    )
    expect(document.body.textContent).toContain('应用')

    const applyButton = Array.from(document.querySelectorAll('button')).find((node) => node.textContent === '应用')
    expect(applyButton).toBeTruthy()
    await new DOMWrapper(applyButton as Element).trigger('click')
    await flush()

    expect(api.applyTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: 't1', productIds: ['p1'], overwriteExisting: true }),
    )
    wrapper.unmount()
  })
})
