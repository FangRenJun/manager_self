<script setup lang="ts">
import { formatFieldLabel } from '@allegro/core/labels'
import { NAlert, NButton, NDataTable, NSpace, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h } from 'vue'
import { RouterLink } from 'vue-router'

import type { PackImportRow } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { usePackImportStore } from '../stores/packImport'

const store = usePackImportStore()

const ACTION_META: Record<PackImportRow['action'], { label: string; type: 'success' | 'info' | 'warning' | 'default' }> = {
  create: { label: '新建', type: 'success' },
  update: { label: '更新', type: 'info' },
  conflict: { label: '冲突', type: 'warning' },
  skip: { label: '跳过', type: 'default' },
}

const table = useResizableColumns('pack-import-rows', {
  entity_type: 80,
  key: 200,
  name: 220,
  action: 90,
  fields: 320,
  reason: 260,
})

const columns = computed<DataTableColumns<PackImportRow>>(() => [
  {
    title: '类型',
    key: 'entity_type',
    ...table.size('entity_type'),
    render: (row) => (row.entity_type === 'product' ? '商品' : '图片'),
  },
  { title: 'EXTERNAL_ID / 图片 ID', key: 'key', ...table.size('key'), ellipsis: { tooltip: true } },
  { title: '标题', key: 'name', ...table.size('name'), ellipsis: { tooltip: true } },
  {
    title: '判定',
    key: 'action',
    ...table.size('action'),
    render: (row) =>
      h(NTag, { size: 'small', type: ACTION_META[row.action].type }, { default: () => ACTION_META[row.action].label }),
  },
  {
    title: '涉及字段',
    key: 'fields',
    ...table.size('fields'),
    render: (row) => row.fields.map((field) => formatFieldLabel(field)).join('、'),
  },
  { title: '原因', key: 'reason', ...table.size('reason'), render: (row) => row.reason ?? '' },
])

async function pick(): Promise<void> {
  await store.pickAndPreview()
}

async function apply(): Promise<void> {
  await store.apply()
}
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NSpace align="center" justify="space-between">
      <h2 style="margin: 0">导入离线包</h2>
      <NSpace>
        <RouterLink to="/export">去导出</RouterLink>
        <RouterLink to="/sync/conflicts">冲突处理</RouterLink>
      </NSpace>
    </NSpace>

    <NSpace align="center">
      <NButton :loading="store.loading" @click="pick">选择 .allegro-pack</NButton>
      <NButton type="primary" :disabled="!store.canImport" :loading="store.importing" @click="apply">确认导入</NButton>
      <span v-if="store.preview">{{ store.preview.file_name }}</span>
    </NSpace>

    <NAlert v-if="store.error" type="error" title="导入失败">{{ store.error }}</NAlert>

    <template v-if="store.preview">
      <NAlert v-for="issue in store.preview.errors" :key="issue.code" type="error" :title="issue.code">
        {{ issue.message }}
      </NAlert>

      <NAlert v-if="store.preview.manifest" type="info" title="离线包信息">
        版本 {{ store.preview.manifest.pack_version }} · 类型 {{ store.preview.manifest.export_type }} · 记录数
        {{ store.preview.manifest.record_count }} · 含图片二进制
        {{ store.preview.manifest.includes_assets ? '是' : '否' }} · 导出设备
        {{ store.preview.manifest.device_id }} · 导出时间 {{ store.preview.manifest.created_at }} · 校验和
        {{ store.preview.checksum_ok ? '通过' : '不通过' }}
      </NAlert>

      <NAlert type="default" title="导入判定">
        新建 {{ store.preview.counts.create }} · 更新 {{ store.preview.counts.update }} · 冲突
        {{ store.preview.counts.conflict }} · 跳过 {{ store.preview.counts.skip }} · 图片
        {{ store.preview.assets.in_pack }}/{{ store.preview.assets.total }}（仅 URL
        {{ store.preview.assets.url_only }}）
      </NAlert>

      <NAlert v-for="(warning, index) in store.preview.warnings" :key="index" type="warning">{{ warning }}</NAlert>

      <NAlert v-if="store.hasConflicts" type="warning" title="存在字段级冲突">
        本机在离线包导出之后改过同一字段，导入不会覆盖本机值；冲突写入 conflict_logs 并阻塞同步，请在冲突处理页逐条裁定。
      </NAlert>

      <NAlert v-if="store.result" :type="store.result.blocked ? 'warning' : 'success'" title="导入结果">
        新建 {{ store.result.counts.create }} · 更新 {{ store.result.counts.update }} · 冲突
        {{ store.result.counts.conflict }} · 跳过 {{ store.result.counts.skip }} · 写入字段
        {{ store.result.applied_fields }} · 落盘图片 {{ store.result.written_asset_files }}
        <template v-if="store.result.blocked">；存在未解决冲突，同步已阻塞</template>
      </NAlert>

      <NDataTable
        :columns="columns"
        :data="store.preview.rows"
        :row-key="(row: PackImportRow) => `${row.entity_type}:${row.entity_id}`"
        :max-height="420"
        size="small"
        :scroll-x="table.scrollX.value"
        @unstable-column-resize="table.onColumnResize"
      />
    </template>

    <NAlert v-else type="default" title="尚未选择离线包">
      选择桌面端导出的 .allegro-pack 后会先出只读预览，确认判定无误再点「确认导入」。导入走与同步相同的合并口径：新变化写
      change_logs（source=pack），冲突写 conflict_logs 并阻塞同步。
    </NAlert>
  </div>
</template>
