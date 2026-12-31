<script setup lang="ts">
import { CSV_IGNORE_TARGET } from '@allegro/core/csv'
import {
  NAlert,
  NButton,
  NDataTable,
  NInput,
  NSelect,
  NSpace,
  NStep,
  NSteps,
  NSwitch,
  NTag,
  useMessage,
} from 'naive-ui'
import type { DataTableColumns, SelectOption } from 'naive-ui'
import { computed, h, onMounted, ref, watch } from 'vue'

import type { CsvDelimiter, ImportPreviewRow, ImportRowIssue } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useImportStore } from '../stores/import'
import { IMPORT_TARGET_OPTIONS, guessFieldMap } from '../util/csv-import'

const store = useImportStore()
const message = useMessage()
const saveMappingName = ref('')
const targetOptions: SelectOption[] = IMPORT_TARGET_OPTIONS.map((option) => ({
  label: option.label,
  value: option.value,
}))

onMounted(() => {
  void store.loadMappings()
  void store.loadTemplates()
})

const fileName = computed(() => store.filePath.split(/[\\/]/).pop() ?? '')

const mappingPresets = computed(() =>
  store.mappings.map((mapping) => ({
    label: `${mapping.name}（${Object.keys(mapping.field_map).length} 列）`,
    value: mapping.mapping_id,
  })),
)

function applyPreset(mappingId: string | null): void {
  const mapping = store.mappings.find((item) => item.mapping_id === mappingId)
  if (mapping) store.applyMapping(mapping)
}

function guessAgain(): void {
  store.fieldMap = guessFieldMap(store.headers)
}

async function saveMapping(): Promise<void> {
  const name = saveMappingName.value.trim()
  if (!name) {
    message.warning('请填写映射名称')
    return
  }
  await store.saveMapping(name)
  if (!store.error) message.success('映射已保存')
}

const mappingRows = computed(() =>
  store.headers.map((header, index) => ({
    header,
    sample: store.detected?.sample_rows[0]?.[index] ?? '',
    target: store.fieldMap[header] ?? CSV_IGNORE_TARGET,
  })),
)

const previewTable = useResizableColumns('import-preview', {
  row: 80,
  sygnatura: 180,
  name: 220,
  status: 140,
  issues: 260,
})
const errorTable = useResizableColumns('import-errors', {
  row: 80,
  csv_column: 160,
  field: 160,
  code: 180,
  message: 260,
})

const previewColumns = computed<DataTableColumns<ImportPreviewRow>>(() => [
  { title: '行', key: 'row', ...previewTable.size('row') },
  { title: 'EXTERNAL_ID', key: 'sygnatura', ...previewTable.size('sygnatura'), ellipsis: { tooltip: true } },
  { title: '标题', key: 'name', ...previewTable.size('name'), ellipsis: { tooltip: true } },
  {
    title: '状态',
    key: 'status',
    ...previewTable.size('status'),
    render: (row) =>
      h(
        NTag,
        {
          size: 'small',
          type:
            row.status === 'ok'
              ? 'success'
              : row.status === 'error'
                ? 'error'
                : row.status === 'conflict'
                  ? 'warning'
                  : 'default',
        },
        { default: () => statusLabel(row.status) },
      ),
  },
  {
    title: '问题',
    key: 'issues',
    ...previewTable.size('issues'),
    render: (row) => row.issues.map((issue) => issue.message).join('；'),
  },
])

function statusLabel(status: ImportPreviewRow['status']): string {
  if (status === 'ok') return '可导入'
  if (status === 'duplicate') return '已存在（跳过）'
  if (status === 'conflict') return '已删除冲突'
  return '错误'
}

function rowClassName(row: ImportPreviewRow): string {
  if (row.status === 'error') return 'bg-red-50'
  if (row.status === 'duplicate') return 'bg-amber-50'
  if (row.status === 'conflict') return 'bg-orange-50'
  return ''
}

const previewRowKey = (row: ImportPreviewRow): string => String(row.row)

const errorColumns = computed<DataTableColumns<ImportRowIssue>>(() => [
  { title: '行', key: 'row', ...errorTable.size('row') },
  { title: 'CSV 列', key: 'csv_column', ...errorTable.size('csv_column') },
  { title: '字段', key: 'field', ...errorTable.size('field'), render: (row) => row.field ?? '' },
  { title: '错误码', key: 'code', ...errorTable.size('code') },
  { title: '说明', key: 'message', ...errorTable.size('message') },
])

const errorRowKey = (row: ImportRowIssue): string => `${row.row}-${row.code}-${row.csv_column}`

watch(
  () => [store.applyTemplate, store.applyTemplateId],
  () => {
    if (store.step === 3 && store.preview) void store.previewImport()
  },
)

function goMapping(): void {
  store.step = 2
}

function goPreview(): void {
  void store.previewImport()
}

async function commit(): Promise<void> {
  await store.commit()
}

async function downloadErrors(): Promise<void> {
  const filePath = await store.saveErrorReport()
  if (filePath) message.success(`错误报告已保存：${filePath}`)
}
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace align="center" :size="8">
      <span class="text-lg font-semibold text-neutral-800">CSV 导入</span>
      <NTag size="small" type="info">Phase 4</NTag>
      <span class="text-xs text-neutral-500">图片、AI 标记与上架设置不通过 CSV 导入</span>
      <NButton class="ml-auto" size="small" @click="store.reset()">重新开始</NButton>
    </NSpace>

    <NSteps :current="store.step" size="small">
      <NStep title="选择文件" description="编码 / 分隔符" />
      <NStep title="字段映射" description="列 → 字段" />
      <NStep title="预览" description="前 50 行" />
      <NStep title="结果" description="成功 / 失败" />
    </NSteps>

    <template v-if="store.step === 1">
      <NSpace align="center" :size="12">
        <NButton type="primary" :loading="store.inspecting" @click="store.pickFile()">选择 CSV 文件</NButton>
        <span v-if="fileName" class="text-sm text-neutral-600">{{ fileName }}</span>
      </NSpace>

      <template v-if="store.detected">
        <div class="flex flex-wrap items-center gap-6 rounded border border-neutral-200 bg-white p-4 text-sm">
          <div class="flex items-center gap-2">
            <span class="text-neutral-500">编码（自动识别）</span>
            <NTag size="small" type="info">
              {{ store.encoding === 'utf-8-bom' ? 'UTF-8 BOM' : 'UTF-8' }}
            </NTag>
          </div>
          <div class="flex items-center gap-2">
            <span class="text-neutral-500">分隔符</span>
            <NSelect
              class="w-32"
              size="small"
              :value="store.delimiter"
              :options="[
                { label: '逗号 ,', value: ',' },
                { label: '分号 ;', value: ';' },
              ]"
              @update:value="(value: CsvDelimiter) => store.setDelimiter(value)"
            />
          </div>
          <span class="text-neutral-500">数据行：{{ store.detected.total_rows }}</span>
          <span class="text-neutral-500">列数：{{ store.headers.length }}</span>
        </div>

        <div class="overflow-auto rounded border border-neutral-200 bg-white">
          <table class="w-full text-sm">
            <thead class="bg-neutral-50 text-neutral-600">
              <tr>
                <th v-for="header in store.headers" :key="header" class="whitespace-nowrap px-3 py-2 text-left">
                  {{ header || '（空列）' }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, index) in store.detected.sample_rows" :key="index" class="border-t border-neutral-100">
                <td v-for="(header, cellIndex) in store.headers" :key="header" class="whitespace-nowrap px-3 py-1 text-neutral-700">
                  {{ row[cellIndex] ?? '' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <NSpace>
          <NButton type="primary" @click="goMapping">下一步：字段映射</NButton>
        </NSpace>
      </template>
    </template>

    <template v-else-if="store.step === 2">
      <div class="flex flex-wrap items-center gap-4 rounded border border-neutral-200 bg-white p-4 text-sm">
        <div class="flex items-center gap-2">
          <span class="text-neutral-500">已保存映射</span>
          <NSelect
            class="w-64"
            size="small"
            clearable
            :value="store.mappingId"
            :options="mappingPresets"
            placeholder="按表头自动匹配，或选择历史映射"
            @update:value="applyPreset"
          />
        </div>
        <NButton size="small" @click="guessAgain">按表头重新猜测</NButton>
        <div class="ml-auto flex items-center gap-2">
          <NInput v-model:value="saveMappingName" size="small" placeholder="映射名称" class="w-48" />
          <NButton size="small" :loading="store.savingMapping" @click="saveMapping">保存映射</NButton>
        </div>
      </div>

      <div class="overflow-auto rounded border border-neutral-200 bg-white">
        <table class="w-full text-sm">
          <thead class="bg-neutral-50 text-neutral-600">
            <tr>
              <th class="px-3 py-2 text-left">CSV 列名</th>
              <th class="px-3 py-2 text-left">示例值</th>
              <th class="w-96 px-3 py-2 text-left">映射目标</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in mappingRows" :key="row.header" class="border-t border-neutral-100">
              <td class="px-3 py-2">{{ row.header || '（空列）' }}</td>
              <td class="max-w-xs truncate px-3 py-2 text-neutral-500">{{ row.sample }}</td>
              <td class="px-3 py-2">
                <NSelect
                  size="small"
                  filterable
                  tag
                  :value="row.target"
                  :options="targetOptions"
                  placeholder="输入 category_params.<param_id> 可映射类目参数"
                  @update:value="(value: string) => (store.fieldMap[row.header] = value)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <NAlert v-if="store.missingTargets.length > 0" type="warning">
        缺少必填映射：{{ store.missingTargets.join('、') }}
      </NAlert>

      <NSpace>
        <NButton @click="store.step = 1">上一步</NButton>
        <NButton type="primary" :disabled="!store.canPreview" :loading="store.previewing" @click="goPreview">
          下一步：预览
        </NButton>
      </NSpace>
    </template>

    <template v-else-if="store.step === 3">
      <div class="flex flex-wrap items-center gap-4 rounded border border-neutral-200 bg-white p-4 text-sm">
        <div class="flex items-center gap-2">
          <NSwitch :value="store.applyTemplate" @update:value="(value: boolean) => (store.applyTemplate = value)" />
          <span class="text-neutral-600">套用商品模板补空（价格 / GTIN / 安全信息永不填充）</span>
        </div>
        <NSelect
          class="w-72"
          size="small"
          clearable
          :disabled="!store.applyTemplate"
          :value="store.applyTemplateId"
          :options="store.templates.map((template) => ({ label: template.name, value: template.template_id }))"
          placeholder="选择模板"
          @update:value="(value: string | null) => (store.applyTemplateId = value)"
        />
      </div>

      <NSpace align="center" :size="8">
        <NTag size="small">共 {{ store.preview?.total ?? 0 }} 行</NTag>
        <NTag size="small" type="error">错误 {{ store.preview?.error_count ?? 0 }}</NTag>
        <NTag size="small" type="warning">已存在 {{ store.preview?.duplicate_count ?? 0 }}</NTag>
        <NTag size="small" type="warning">冲突 {{ store.preview?.conflict_count ?? 0 }}</NTag>
        <span class="text-xs text-neutral-500">预览仅展示前 50 行，导入按全文件执行</span>
      </NSpace>

      <NAlert type="info" :bordered="false">
        STOCK 空值按 0 入库（`stock=0` 不算空值，套用模板时不会被填充）；CATEGORY 为空按空值入库，仅提示、不阻断提交。
      </NAlert>

      <NDataTable
        :columns="previewColumns"
        :data="store.preview?.preview_rows ?? []"
        :loading="store.previewing"
        :row-class-name="rowClassName"
        :row-key="previewRowKey"
        :pagination="false"
        max-height="28rem"
        :scroll-x="previewTable.scrollX.value"
        @unstable-column-resize="previewTable.onColumnResize"
      />

      <NSpace>
        <NButton @click="store.step = 2">上一步</NButton>
        <NButton type="primary" :loading="store.committing" @click="commit">开始导入</NButton>
      </NSpace>
    </template>

    <template v-else>
      <NAlert :type="(store.result?.failed ?? 0) > 0 ? 'warning' : 'success'">
        导入完成：成功 {{ store.result?.created ?? 0 }} 行，失败 {{ store.result?.failed ?? 0 }} 行。STOCK 空值按 0 入库，CATEGORY 空值按空值入库。
      </NAlert>

      <NDataTable
        v-if="(store.result?.errors.length ?? 0) > 0"
        :columns="errorColumns"
        :data="store.result?.errors ?? []"
        :row-key="errorRowKey"
        :pagination="{ pageSize: 20, showSizePicker: false }"
        max-height="24rem"
        :scroll-x="errorTable.scrollX.value"
        @unstable-column-resize="errorTable.onColumnResize"
      />

      <NSpace>
        <NButton
          type="primary"
          :disabled="(store.result?.errors.length ?? 0) === 0"
          @click="downloadErrors"
        >
          下载错误报告
        </NButton>
        <NButton @click="store.reset()">再导入一个文件</NButton>
      </NSpace>
    </template>
  </div>
</template>
