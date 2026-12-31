<script setup lang="ts">
import { NAlert, NButton, NDataTable, NPopconfirm, NSpace, NTag, useMessage } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted } from 'vue'
import { useRouter } from 'vue-router'

import type { ProductTemplate } from '@allegro/core'

import { useResizableColumns } from '../composables/useResizableColumns'
import { useTemplateStore } from '../stores/template'
import { twoLineHeader } from '../util/labels'
import { formatTemplateScope } from '../util/template-scope'
import { formatDateTime } from '../util/datetime'

const store = useTemplateStore()
const router = useRouter()
const message = useMessage()

onMounted(() => {
  void store.load()
})

const table = useResizableColumns('templates', {
  name: 240,
  template_type: 180,
  priority: 120,
  version: 100,
  updated_at: 200,
  actions: 180,
})

const columns = computed<DataTableColumns<ProductTemplate>>(() => [
  { title: twoLineHeader('template_name'), key: 'name', ...table.size('name'), ellipsis: { tooltip: true } },
  { title: twoLineHeader('template_type'), key: 'template_type', ...table.size('template_type'),
    render: (row) => formatTemplateScope(row.template_type) },
  { title: twoLineHeader('priority'), key: 'priority', ...table.size('priority') },
  { title: 'v', key: 'version', ...table.size('version'), render: (row) => `v${row.version}` },
  { title: twoLineHeader('updated_at'), key: 'updated_at', ...table.size('updated_at'), render: (row) => formatDateTime(row.updated_at) },
  {
    title: '操作',
    key: 'actions',
    ...table.size('actions'),
    render: (row) =>
      h(NSpace, { size: 8 }, {
        default: () => [
          h(NButton, { size: 'small', onClick: () => router.push(`/templates/${row.template_id}/edit`) }, { default: () => '编辑' }),
          h(
            NPopconfirm,
            { onPositiveClick: () => void remove(row) },
            {
              trigger: () => h(NButton, { size: 'small', type: 'error', ghost: true }, { default: () => '删除' }),
              default: () => `删除模板「${row.name}」？`,
            },
          ),
        ],
      }),
  },
])

async function remove(row: ProductTemplate): Promise<void> {
  try {
    await store.remove(row.template_id)
    message.success('模板已删除')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace justify="space-between" align="center">
      <NSpace :size="8" align="center">
        <span class="text-lg font-semibold text-neutral-800">模板管理</span>
        <NTag size="small" type="info">Phase 3</NTag>
        <span class="text-xs text-neutral-500">共 {{ store.templates.length }} 个（旧 dev_ 样例可用 seed:dev --clean 清理）</span>
      </NSpace>
      <NSpace :size="8">
        <NButton :loading="store.loading" @click="store.load()">刷新</NButton>
        <NButton type="primary" @click="router.push('/templates/new')">新建模板</NButton>
      </NSpace>
    </NSpace>

    <NDataTable
      :columns="columns"
      :data="store.templates"
      :loading="store.loading"
      :row-key="(row: ProductTemplate) => row.template_id"
      :pagination="{ pageSize: 50, showSizePicker: false }"
      :scroll-x="table.scrollX.value"
      @unstable-column-resize="table.onColumnResize"
    />
  </div>
</template>
