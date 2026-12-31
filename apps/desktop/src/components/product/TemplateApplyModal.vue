<script setup lang="ts">
import { NAlert, NButton, NDataTable, NModal, NSelect, NSpace, NSwitch, NTag, useMessage } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted, ref, watch } from 'vue'

import { formatFieldLabel, formatEnumOption } from '@allegro/core/labels'

import type { TemplateApplyChange, TemplateApplyPreviewItem } from '../../api'
import { useResizableColumns } from '../../composables/useResizableColumns'
import { useTemplateStore } from '../../stores/template'
import { formatTemplateScope } from '../../util/template-scope'

const props = defineProps<{ show: boolean; productIds: string[] }>()
const emit = defineEmits<{ (event: 'update:show', value: boolean): void; (event: 'applied'): void }>()

const store = useTemplateStore()
const message = useMessage()

const templateId = ref<string | null>(null)
const overwriteExisting = ref(false)
const applying = ref(false)

const templateOptions = computed(() =>
  store.templates.map((template) => ({
    label: `${template.name}（v${template.version} · ${formatTemplateScope(template.template_type)}）`,
    value: template.template_id,
  })),
)

interface PreviewRow {
  key: string
  productLabel: string
  field: string
  currentValue: string
  templateValue: string
  policy: string
  action: TemplateApplyChange['action']
  actionText: string
}

function stringify(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

const rows = computed<PreviewRow[]>(() => {
  const result: PreviewRow[] = []
  for (const item of store.preview as TemplateApplyPreviewItem[]) {
    for (const change of item.changes) {
      result.push({
        key: `${item.productId}:${change.field}`,
        productLabel: `${item.sygnatura} · ${item.name}`,
        field: formatFieldLabel(change.field),
        currentValue: stringify(change.currentValue),
        templateValue: stringify(change.templateValue),
        policy: change.policy ? formatEnumOption('template_field_policy', change.policy) : '—',
        action: change.action,
        actionText:
          change.action === 'apply' ? '应用' : change.action === 'keep' ? '保留（非空）' : `跳过（${change.reason ?? '无值'}）`,
      })
    }
  }
  return result
})

const applyCount = computed(() => rows.value.filter((row) => row.action === 'apply').length)

const ACTION_TYPE: Record<TemplateApplyChange['action'], 'success' | 'default' | 'warning'> = {
  apply: 'success',
  keep: 'default',
  skip: 'warning',
}

const table = useResizableColumns('template-apply', {
  productLabel: 220,
  field: 240,
  currentValue: 160,
  templateValue: 160,
  policy: 150,
  actionText: 170,
})

const columns = computed<DataTableColumns<PreviewRow>>(() => [
  { title: '商品', key: 'productLabel', ...table.size('productLabel'), ellipsis: { tooltip: true } },
  { title: '字段', key: 'field', ...table.size('field'), ellipsis: { tooltip: true } },
  { title: '当前值', key: 'currentValue', ...table.size('currentValue'), ellipsis: { tooltip: true } },
  { title: '模板值', key: 'templateValue', ...table.size('templateValue'), ellipsis: { tooltip: true } },
  { title: '策略', key: 'policy', ...table.size('policy'), ellipsis: { tooltip: true } },
  {
    title: '动作',
    key: 'actionText',
    ...table.size('actionText'),
    render: (row) => h(NTag, { size: 'small', type: ACTION_TYPE[row.action] }, { default: () => row.actionText }),
  },
])

async function refreshPreview(): Promise<void> {
  if (!templateId.value || props.productIds.length === 0) return
  try {
    await store.loadPreview({
      templateId: templateId.value,
      productIds: props.productIds,
      overwriteExisting: overwriteExisting.value,
    })
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function openModal(): Promise<void> {
  await store.load()
  if (!templateId.value && store.templates.length > 0) {
    templateId.value = store.templates[0]!.template_id
    return
  }
  await refreshPreview()
}

onMounted(() => {
  if (props.show) void openModal()
})

watch(
  () => props.show,
  (visible) => {
    if (visible) void openModal()
  },
)

watch([templateId, overwriteExisting], () => {
  if (props.show) void refreshPreview()
})

async function apply(): Promise<void> {
  if (!templateId.value) {
    message.warning('请先选择模板')
    return
  }
  applying.value = true
  try {
    const summary = await store.apply({
      templateId: templateId.value,
      productIds: props.productIds,
      overwriteExisting: overwriteExisting.value,
    })
    message.success(
      `已应用：${summary.appliedProducts} 个商品 / ${summary.appliedFields} 个字段（跳过 ${summary.skippedProducts} 个）`,
    )
    emit('applied')
    emit('update:show', false)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    applying.value = false
  }
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    style="width: 1080px"
    title="批量应用模板（仅单个模板）"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <div class="flex flex-col gap-4">
      <NSpace align="center" :size="12">
        <NSelect
          v-model:value="templateId"
          style="width: 360px"
          clearable
          :options="templateOptions"
          placeholder="选择要应用的模板"
        />
        <NSpace align="center" :size="6">
          <NSwitch v-model:value="overwriteExisting" />
          <span class="text-sm text-neutral-600">覆盖已有值（overwrite_existing）</span>
        </NSpace>
        <span class="text-sm text-neutral-500">已选 {{ productIds.length }} 个商品 · 将写入 {{ applyCount }} 个字段</span>
      </NSpace>

      <NAlert type="info" :bordered="false">
        `price` / `gtin` 永不由模板填充；多模板叠加应用留 Phase 4。
      </NAlert>

      <NDataTable
        :columns="columns"
        :data="rows"
        :loading="store.previewLoading"
        :row-key="(row: PreviewRow) => row.key"
        :max-height="420"
        size="small"
        :scroll-x="table.scrollX.value"
        @unstable-column-resize="table.onColumnResize"
      />
    </div>

    <template #footer>
      <NSpace justify="end">
        <NButton @click="emit('update:show', false)">取消</NButton>
        <NButton type="primary" :loading="applying" :disabled="!templateId" @click="apply">应用</NButton>
      </NSpace>
    </template>
  </NModal>
</template>
