<script setup lang="ts">
import { formatFieldLabel } from '@allegro/core/labels'
import { NAlert, NButton, NDataTable, NInput, NModal, NSpace, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'

import type { ConflictResolution, SyncConflict } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useSyncStore } from '../stores/sync'

const store = useSyncStore()
const manualTarget = ref<SyncConflict | null>(null)
const manualText = ref('')
const manualError = ref('')

function display(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

function when(value: string | null): string {
  return value ?? '—'
}

/** 手动合并输入：优先 JSON，纯数字转 number，其余按字符串。 */
function parseManual(text: string): unknown {
  const trimmed = text.trim()
  if (trimmed.length === 0) return null
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : trimmed
  }
}

async function resolve(conflict: SyncConflict, resolution: ConflictResolution, manualValue?: unknown): Promise<void> {
  await store.resolve(conflict.conflict_id, resolution, manualValue)
}

function openManual(conflict: SyncConflict): void {
  manualTarget.value = conflict
  manualText.value = display(conflict.local_value)
  manualError.value = ''
}

async function submitManual(): Promise<void> {
  const target = manualTarget.value
  if (!target) return
  if (manualText.value.trim().length === 0) {
    manualError.value = '请输入合并后的值'
    return
  }
  await resolve(target, 'manual', parseManual(manualText.value))
  manualTarget.value = null
}

const table = useResizableColumns('sync-conflicts', {
  entity: 190,
  field: 170,
  local_value: 180,
  remote_value: 180,
  peer_name: 150,
  created_at: 190,
  actions: 250,
})

const columns = computed<DataTableColumns<SyncConflict>>(() => [
  { title: '实体', key: 'entity', ...table.size('entity'), render: (row) => `${row.entity_type} / ${row.entity_id}` },
  {
    title: '字段',
    key: 'field',
    ...table.size('field'),
    render: (row) => h('div', { class: 'flex flex-col' }, [
      h('span', { class: 'text-neutral-800' }, formatFieldLabel(row.field)),
      h('span', { class: 'text-xs text-neutral-400' }, row.field),
    ]),
  },
  { title: '本机值', key: 'local_value', ...table.size('local_value'), render: (row) => display(row.local_value) },
  { title: '对端值', key: 'remote_value', ...table.size('remote_value'), render: (row) => display(row.remote_value) },
  { title: '对端设备', key: 'peer_name', ...table.size('peer_name') },
  { title: '发生时间', key: 'created_at', ...table.size('created_at'), render: (row) => when(row.created_at) },
  {
    title: '操作',
    key: 'actions',
    ...table.size('actions'),
    render: (row) =>
      h(NSpace, { size: 4 }, {
        default: () => [
          h(NButton, {
            size: 'tiny',
            disabled: store.busy,
            onClick: () => void resolve(row, 'keep_local'),
          }, { default: () => '保留本机' }),
          h(NButton, {
            size: 'tiny',
            disabled: store.busy,
            onClick: () => void resolve(row, 'keep_remote'),
          }, { default: () => '保留对端' }),
          h(NButton, {
            size: 'tiny',
            type: 'primary',
            disabled: store.busy,
            onClick: () => openManual(row),
          }, { default: () => '手动合并' }),
        ],
      }),
  },
])

const rowKey = (row: SyncConflict): string => row.conflict_id

onMounted(() => {
  void store.load()
})
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace align="center" :size="8">
      <span class="text-lg font-semibold text-neutral-800">同步冲突</span>
      <NTag size="small" :type="store.unresolved > 0 ? 'warning' : 'success'">
        {{ store.unresolved }} 条未解决
      </NTag>
      <NSpace class="ml-auto" :size="8">
        <NButton size="small" tag="a">
          <RouterLink to="/sync">返回同步页</RouterLink>
        </NButton>
        <NButton size="small" :loading="store.loading" @click="store.loadConflicts()">刷新</NButton>
      </NSpace>
    </NSpace>

    <NAlert v-if="store.unresolved > 0" type="warning">
      存在未解决冲突，同步已阻塞；逐条选择「保留本机 / 保留对端 / 手动合并」后自动解封。
    </NAlert>
    <NAlert v-else type="success">全部冲突已解决，可以继续同步。</NAlert>

    <div class="rounded border border-neutral-200 bg-white p-4">
      <NDataTable
        :columns="columns"
        :data="store.conflicts"
        :row-key="rowKey"
        :loading="store.loading"
        size="small"
        :scroll-x="table.scrollX.value"
        @unstable-column-resize="table.onColumnResize"
      />
    </div>

    <NModal
      :show="manualTarget !== null"
      preset="dialog"
      title="手动合并"
      positive-text="确认合并"
      negative-text="取消"
      @positive-click="submitManual"
      @negative-click="manualTarget = null"
      @close="manualTarget = null"
    >
      <div class="flex flex-col gap-2">
        <p v-if="manualTarget" class="text-xs text-neutral-500">
          字段 {{ formatFieldLabel(manualTarget.field) }}；本机
          {{ display(manualTarget.local_value) }} / 对端 {{ display(manualTarget.remote_value) }}
        </p>
        <NInput v-model:value="manualText" type="textarea" :rows="3" placeholder="输入合并后的值（JSON 或纯文本）" />
        <p v-if="manualError" class="text-xs text-red-500">{{ manualError }}</p>
      </div>
    </NModal>
  </div>
</template>
