<script setup lang="ts">
import { NAlert, NButton, NDataTable, NSpace, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted } from 'vue'
import { useRouter } from 'vue-router'

import type { ExportJobRecord } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useExportStore } from '../stores/export'

const store = useExportStore()
const router = useRouter()

const STATUS_LABELS: Record<ExportJobRecord['status'], string> = {
  queued: '排队中',
  running: '运行中',
  succeeded: '成功',
  failed: '失败',
  cancelled: '已取消',
}

function statusType(status: ExportJobRecord['status']): 'default' | 'info' | 'success' | 'warning' | 'error' {
  if (status === 'succeeded') return 'success'
  if (status === 'failed') return 'error'
  if (status === 'cancelled') return 'warning'
  if (status === 'running') return 'info'
  return 'default'
}

const table = useResizableColumns('export-jobs', {
  created_at: 200,
  status: 100,
  selected_count: 90,
  warnings_count: 90,
  error_message: 240,
  file_path: 260,
  actions: 90,
})

const columns = computed<DataTableColumns<ExportJobRecord>>(() => [
  { title: '创建时间', key: 'created_at', ...table.size('created_at') },
  {
    title: '状态',
    key: 'status',
    ...table.size('status'),
    render: (row) => h(NTag, { size: 'small', type: statusType(row.status) }, { default: () => STATUS_LABELS[row.status] }),
  },
  { title: '商品数', key: 'selected_count', ...table.size('selected_count') },
  { title: '警告数', key: 'warnings_count', ...table.size('warnings_count') },
  { title: '失败原因', key: 'error_message', ...table.size('error_message'), render: (row) => row.error_message ?? '' },
  { title: '文件', key: 'file_path', ...table.size('file_path'), ellipsis: { tooltip: true }, render: (row) => row.file_path || row.file_name },
  {
    title: '操作',
    key: 'actions',
    ...table.size('actions'),
    render: (row) =>
      row.status === 'queued' || row.status === 'running'
        ? h(NButton, { size: 'small', onClick: () => void store.cancel(row.job_id) }, { default: () => '取消' })
        : '',
  },
])

const jobKey = (row: ExportJobRecord): string => row.job_id

onMounted(() => {
  void store.loadJobs()
})
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace align="center" :size="8">
      <span class="text-lg font-semibold text-neutral-800">导出记录</span>
      <NTag size="small" type="info">Phase 4</NTag>
      <NSpace class="ml-auto" :size="8">
        <NButton size="small" :loading="store.loadingJobs" @click="store.loadJobs()">刷新</NButton>
        <NButton size="small" @click="router.push('/export')">返回导出</NButton>
      </NSpace>
    </NSpace>

    <p class="text-xs text-neutral-500">
      `queued` → `running` → `succeeded` / `failed`；用户取消落 `cancelled`，不置商品为 exported。
    </p>

    <NDataTable
      :columns="columns"
      :data="store.jobs"
      :loading="store.loadingJobs"
      :row-key="jobKey"
      :pagination="{ pageSize: 20, showSizePicker: false }"
      max-height="32rem"
      size="small"
      :scroll-x="table.scrollX.value"
      @unstable-column-resize="table.onColumnResize"
    />
  </div>
</template>
