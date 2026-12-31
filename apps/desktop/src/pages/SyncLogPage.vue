<script setup lang="ts">
import { formatFieldLabel } from '@allegro/core/labels'
import { NAlert, NButton, NDataTable, NSelect, NSpace, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'

import type { SyncLogEntry, SyncLogPeer } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useSyncStore } from '../stores/sync'

const store = useSyncStore()

const SOURCE_LABELS: Record<string, string> = {
  desktop: '桌面端',
  mobile: '移动端',
  import: 'CSV 导入',
  pack: '离线包',
  remote: '局域网同步',
}
const ACTION_LABELS: Record<string, string> = { create: '新建', update: '修改', delete: '删除' }
const STATUS_LABELS: Record<string, string> = {
  idle: '空闲',
  running: '同步中',
  blocked_by_conflict: '冲突阻塞',
  success: '成功',
  failed: '失败',
}
const STATUS_TAG_TYPE: Record<string, 'default' | 'info' | 'success' | 'warning' | 'error'> = {
  idle: 'default',
  running: 'info',
  blocked_by_conflict: 'warning',
  success: 'success',
  failed: 'error',
}

const FILTER_OPTIONS = [
  { label: '全部来源', value: '' },
  { label: '桌面端', value: 'desktop' },
  { label: '移动端', value: 'mobile' },
  { label: 'CSV 导入', value: 'import' },
  { label: '离线包', value: 'pack' },
  { label: '局域网同步', value: 'remote' },
]

const source = ref('')

function display(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

async function applySource(value: string): Promise<void> {
  source.value = value
  await store.loadLog(value.length > 0 ? value : undefined)
}

const peersTable = useResizableColumns('sync-log-peers', {
  peer_name: 160,
  peer_device_id: 180,
  sync_status: 110,
  last_sync_at: 190,
  last_sent_seq: 110,
  last_received_seq: 110,
  pending_count: 110,
})
const entriesTable = useResizableColumns('sync-log-entries', {
  seq: 80,
  changed_at: 190,
  source: 110,
  device_id: 150,
  entity: 190,
  field: 170,
  action: 80,
  old_value: 140,
  new_value: 140,
})

const peerColumns = computed<DataTableColumns<SyncLogPeer>>(() => [
  { title: '设备名', key: 'peer_name', ...peersTable.size('peer_name') },
  { title: '设备 ID', key: 'peer_device_id', ...peersTable.size('peer_device_id') },
  {
    title: '状态',
    key: 'sync_status',
    ...peersTable.size('sync_status'),
    render: (row) =>
      h(NTag, { size: 'small', type: STATUS_TAG_TYPE[row.sync_status] ?? 'default' }, {
        default: () => STATUS_LABELS[row.sync_status] ?? row.sync_status,
      }),
  },
  { title: '最近同步', key: 'last_sync_at', ...peersTable.size('last_sync_at'), render: (row) => row.last_sync_at ?? '—' },
  { title: '已推送水位', key: 'last_sent_seq', ...peersTable.size('last_sent_seq') },
  { title: '已接收水位', key: 'last_received_seq', ...peersTable.size('last_received_seq') },
  {
    title: '待推送条数',
    key: 'pending_count',
    ...peersTable.size('pending_count'),
    render: (row) =>
      row.pending_count > 0
        ? h(NTag, { size: 'small', type: 'info' }, { default: () => String(row.pending_count) })
        : '0',
  },
])

const entryColumns = computed<DataTableColumns<SyncLogEntry>>(() => [
  { title: '序号', key: 'seq', ...entriesTable.size('seq') },
  { title: '时间', key: 'changed_at', ...entriesTable.size('changed_at') },
  {
    title: '来源',
    key: 'source',
    ...entriesTable.size('source'),
    render: (row) => SOURCE_LABELS[row.source] ?? row.source,
  },
  {
    title: '设备',
    key: 'device_id',
    ...entriesTable.size('device_id'),
    render: (row) => (row.is_local ? `${row.device_id}（本机）` : row.device_id),
  },
  { title: '实体', key: 'entity', ...entriesTable.size('entity'), render: (row) => `${row.entity_type} / ${row.entity_id}` },
  {
    title: '字段',
    key: 'field',
    ...entriesTable.size('field'),
    render: (row) => h('div', { class: 'flex flex-col' }, [
      h('span', { class: 'text-neutral-800' }, formatFieldLabel(row.field)),
      h('span', { class: 'text-xs text-neutral-400' }, row.field),
    ]),
  },
  {
    title: '动作',
    key: 'action',
    ...entriesTable.size('action'),
    render: (row) => ACTION_LABELS[row.action] ?? row.action,
  },
  { title: '旧值', key: 'old_value', ...entriesTable.size('old_value'), render: (row) => display(row.old_value) },
  { title: '新值', key: 'new_value', ...entriesTable.size('new_value'), render: (row) => display(row.new_value) },
])

onMounted(() => {
  void store.loadLog()
})
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.logError" type="error">{{ store.logError }}</NAlert>
    <NAlert v-if="store.syncLog && store.syncLog.unresolved_conflict_count > 0" type="warning">
      存在 {{ store.syncLog.unresolved_conflict_count }} 条未解决冲突，同步已阻塞。
      <RouterLink to="/sync/conflicts" class="underline">前往处理冲突</RouterLink>
    </NAlert>

    <NSpace align="center" :size="8">
      <span class="text-lg font-semibold text-neutral-800">同步日志</span>
      <RouterLink to="/sync" class="text-sm text-neutral-500 underline">返回局域网同步</RouterLink>
      <NSpace class="ml-auto" :size="8">
        <NSelect
          :value="source"
          size="small"
          style="width: 140px"
          :options="FILTER_OPTIONS"
          :disabled="store.logLoading"
          @update:value="(value: string) => void applySource(value)"
        />
        <NButton size="small" :loading="store.logLoading" @click="void applySource(source)">刷新</NButton>
      </NSpace>
    </NSpace>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <h2 class="mb-3 text-sm font-semibold text-neutral-700">对端状态</h2>
      <p v-if="store.syncLog && store.syncLog.peers.length === 0" class="text-xs text-neutral-500">
        尚未配对任何移动端设备。
      </p>
      <NDataTable
        v-else-if="store.syncLog"
        size="small"
        :columns="peerColumns"
        :data="store.syncLog.peers"
        :row-key="(row: SyncLogPeer) => row.peer_device_id"
        :max-height="240"
        :scroll-x="peersTable.scrollX.value"
        @unstable-column-resize="peersTable.onColumnResize"
      />
      <p v-else class="text-xs text-neutral-500">加载中…</p>
    </section>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <h2 class="mb-3 text-sm font-semibold text-neutral-700">
        变更流水
        <span v-if="store.syncLog" class="ml-2 text-xs font-normal text-neutral-400">
          最近 {{ store.syncLog.entries.length }} 条
        </span>
      </h2>
      <p v-if="store.syncLog && store.syncLog.entries.length === 0" class="text-xs text-neutral-500">
        暂无变更记录。
      </p>
      <NDataTable
        v-else-if="store.syncLog"
        size="small"
        :columns="entryColumns"
        :data="store.syncLog.entries"
        :row-key="(row: SyncLogEntry) => row.seq"
        :max-height="480"
        :scroll-x="entriesTable.scrollX.value"
        @unstable-column-resize="entriesTable.onColumnResize"
      />
      <p v-else class="text-xs text-neutral-500">加载中…</p>
    </section>
  </div>
</template>
