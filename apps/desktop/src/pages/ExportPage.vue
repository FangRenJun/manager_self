<script setup lang="ts">
import { formatEnumOption } from '@allegro/core/labels'
import { NAlert, NButton, NDataTable, NSpace, NSwitch, NTag, useMessage } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import type { ExportColumn, ExportPreviewRow } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useExportStore } from '../stores/export'

const store = useExportStore()
const route = useRoute()
const router = useRouter()
const message = useMessage()

const EXPORT_EXCLUDED_NOTICE =
  'condition、package_condition、safety_info、GPSR 数据不通过 CSV 导出；图片（IMAGE1..IMAGE16 / AI_COCREATED）与上架设置也需在 Allegro 后台或 .allegro-pack 处理。'

const blockedIssues = computed(() => {
  const map: Record<string, string> = {}
  for (const item of store.preview?.blocked ?? []) {
    map[item.product_id] = item.issues
      .filter((issue) => issue.severity === 'error')
      .map((issue) => issue.message)
      .join('；')
  }
  return map
})

const table = useResizableColumns('export-preview', {
  sygnatura: 180,
  name: 220,
  product_status: 110,
  issues: 280,
})

function dynamicWidth(column: ExportColumn): number {
  return table.widths.value[column.key] ?? (column.source === 'category_param' ? 160 : 180)
}

const scrollX = computed(() => {
  let sum = 0
  for (const key of ['sygnatura', 'name', 'product_status', 'issues']) sum += table.widths.value[key] ?? 0
  for (const column of store.preview?.columns ?? []) sum += dynamicWidth(column)
  return sum
})

function valueColumn(column: ExportColumn): DataTableColumns<ExportPreviewRow>[number] {
  return {
    title: column.label,
    key: column.key,
    ...table.size(column.key),
    width: dynamicWidth(column),
    ellipsis: { tooltip: true },
    render: (row: ExportPreviewRow) => row.values[column.key] ?? '',
  }
}

const columns = computed<DataTableColumns<ExportPreviewRow>>(() => [
  { title: 'EXTERNAL_ID', key: 'sygnatura', ...table.size('sygnatura'), fixed: 'left' },
  { title: '标题', key: 'name', ...table.size('name'), fixed: 'left', ellipsis: { tooltip: true } },
  {
    title: '状态',
    key: 'product_status',
    ...table.size('product_status'),
    render: (row) =>
      h(
        NTag,
        { size: 'small', type: row.blocked ? 'error' : 'success' },
        { default: () => (row.blocked ? '阻断' : formatEnumOption('product_status', row.product_status)) },
      ),
  },
  {
    title: '校验问题',
    key: 'issues',
    ...table.size('issues'),
    render: (row) => blockedIssues.value[row.product_id] ?? '',
  },
  ...(store.preview?.columns ?? []).map((column) => valueColumn(column)),
])

function rowClassName(row: ExportPreviewRow): string {
  return row.blocked ? 'bg-red-50' : ''
}

const rowKey = (row: ExportPreviewRow): string => row.product_id

onMounted(() => {
  const raw = route.query.ids
  const text = Array.isArray(raw) ? raw.join(',') : String(raw ?? '')
  store.setProductIds(text.split(',').map((id) => id.trim()).filter((id) => id.length > 0))
  void store.loadPreview()
})

async function exportCsv(): Promise<void> {
  const filePath = await store.exportNow()
  if (filePath) message.success(`导出完成：${filePath}`)
}

async function exportPack(): Promise<void> {
  const result = await store.exportPackNow()
  if (result) message.success(`离线包已生成：${result.file_path}`)
}

async function downloadErrorReport(): Promise<void> {
  const filePath = await store.saveErrorReport()
  if (filePath) message.success(`错误报告已保存：${filePath}`)
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`
}
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>
    <NAlert type="info" :bordered="false">{{ EXPORT_EXCLUDED_NOTICE }}</NAlert>

    <NSpace align="center" :size="8">
      <span class="text-lg font-semibold text-neutral-800">导出 CSV</span>
      <NTag size="small" type="info">Phase 4</NTag>
      <NTag size="small">选中 {{ store.preview?.selected_count ?? 0 }}</NTag>
      <NTag size="small" type="warning">警告 {{ store.warningCount }}</NTag>
      <NTag size="small" :type="store.blockedCount > 0 ? 'error' : 'default'">
        阻断 {{ store.blockedCount }}
      </NTag>
      <NSpace class="ml-auto" :size="8">
        <span class="flex items-center gap-2 text-xs text-neutral-600">
          <NSwitch
            size="small"
            :value="store.includesAssets"
            @update:value="(value: boolean) => (store.includesAssets = value)"
          />
          离线包含图片
        </span>
        <NButton size="small" :loading="store.loadingPreview" @click="store.loadPreview()">重新校验</NButton>
        <NButton size="small" @click="router.push('/export/jobs')">导出记录</NButton>
        <NButton type="primary" :disabled="!store.canExport" :loading="store.running" @click="exportCsv">
          选择保存位置并导出
        </NButton>
        <NButton :disabled="!store.canExport" :loading="store.exportingPack" @click="exportPack">
          导出离线包
        </NButton>
        <NButton size="small" @click="router.push('/pack-import')">导入离线包</NButton>
      </NSpace>
    </NSpace>

    <NAlert v-if="store.blockedCount > 0" type="warning">
      存在阻断项，无法生成 CSV；请修正后点“重新校验”。已删除商品不进入导出。
      <NButton size="small" class="ml-2" @click="downloadErrorReport">下载错误报告</NButton>
    </NAlert>

    <NDataTable
      :columns="columns"
      :data="store.preview?.rows ?? []"
      :loading="store.loadingPreview"
      :row-class-name="rowClassName"
      :row-key="rowKey"
      :pagination="false"
      :scroll-x="scrollX"
      max-height="32rem"
      size="small"
      @unstable-column-resize="table.onColumnResize"
    />

    <div
      v-if="(store.preview?.warnings.length ?? 0) > 0"
      class="rounded border border-neutral-200 bg-white p-3 text-sm"
    >
      <p class="mb-2 font-medium text-neutral-700">警告（不阻断导出）</p>
      <ul class="list-disc pl-5 text-neutral-600">
        <li v-for="(issue, index) in store.preview?.warnings ?? []" :key="`${issue.code}-${index}`">
          {{ issue.message }}<span v-if="issue.field" class="text-neutral-400">（{{ issue.field }}）</span>
        </li>
      </ul>
    </div>

    <div v-if="store.lastPack" class="rounded border border-neutral-200 bg-white p-3 text-sm">
      <p class="mb-2 font-medium text-neutral-700">离线包概览（export_type：{{ store.lastPack.export_type }}）</p>
      <ul class="list-disc space-y-1 pl-5 text-neutral-600">
        <li>文件：{{ store.lastPack.file_name }}（{{ formatSize(store.lastPack.size) }}）</li>
        <li>记录数：{{ store.lastPack.record_count }}（含资产 {{ store.lastPack.asset_count }}）</li>
        <li>资产：{{ store.lastPack.includes_assets ? '包含图片二进制' : '仅元数据（不含二进制）' }}</li>
        <li v-if="store.lastPack.skipped_url_assets > 0" class="text-amber-600">
          跳过 {{ store.lastPack.skipped_url_assets }} 张无本地文件的图片（仅 URL 资产不进离线包）
        </li>
        <li>sha256：<span class="font-mono text-xs">{{ store.lastPack.sha256 }}</span></li>
      </ul>
    </div>

    <p v-if="store.lastFile" class="text-xs text-neutral-500">最近导出文件：{{ store.lastFile }}</p>
  </div>
</template>
