<script setup lang="ts">
import { NAlert, NButton, NDataTable, NSpace, NStatistic } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'

import type { BackupTableStat } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useBackupStore } from '../stores/backup'

const store = useBackupStore()
const showConfirm = ref(false)

const table = useResizableColumns('backup-tables', { name: 220, rows: 120 })

const tableColumns = computed<DataTableColumns<BackupTableStat>>(() => [
  { title: '表名', key: 'name', ...table.size('name') },
  { title: '行数', key: 'rows', ...table.size('rows') },
])

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

const backupTotalRows = computed(() =>
  store.lastBackup?.tables.reduce((sum, row) => sum + row.rows, 0) ?? 0,
)

async function doBackup(): Promise<void> {
  await store.backup()
}

async function doRestore(): Promise<void> {
  await store.confirmRestore()
  showConfirm.value = false
}
</script>

<template>
  <div class="mx-auto flex max-w-4xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace align="center" :size="8">
      <span class="text-lg font-semibold text-neutral-800">数据备份与恢复</span>
      <RouterLink to="/" class="text-sm text-neutral-500 underline">返回环境概览</RouterLink>
    </NSpace>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <h2 class="mb-2 text-sm font-semibold text-neutral-700">立即备份</h2>
      <p class="mb-3 text-xs text-neutral-500">
        把本机数据库（商品、模板、档案、同步日志与冲突记录等全部业务表）完整复制为一个 SQLite 备份文件。
        备份文件自包含，可复制到其它位置保存。
      </p>
      <NButton type="primary" size="small" :loading="store.busy" @click="void doBackup()">
        创建备份
      </NButton>
      <div v-if="store.lastBackup" class="mt-3 text-xs text-neutral-600">
        最近一次备份：<span class="font-mono">{{ store.lastBackup.file_path }}</span>
        （{{ formatSize(store.lastBackup.file_size) }}，共 {{ store.lastBackup.tables.length }} 张表、
        {{ backupTotalRows }} 行）
      </div>
    </section>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <h2 class="mb-2 text-sm font-semibold text-neutral-700">从备份恢复</h2>
      <p class="mb-3 text-xs text-neutral-500">
        选择一个此前创建的备份文件。恢复会先用它覆盖当前数据库；覆盖前系统会自动把当前数据另存一份安全副本。
      </p>
      <NButton size="small" :loading="store.busy" @click="void store.pickRestoreFile()">
        选择备份文件
      </NButton>

      <div v-if="store.restorePreview" class="mt-4 rounded border border-neutral-200 p-3">
        <NSpace align="center" :size="16" class="mb-3">
          <NStatistic label="备份文件" :value="formatSize(store.restorePreview.file_size)" />
          <NStatistic label="schema 版本" :value="store.restorePreview.user_version" />
          <NStatistic label="表数量" :value="store.restorePreview.tables.length" />
        </NSpace>
        <NDataTable
          size="small"
          :columns="tableColumns"
          :data="store.restorePreview.tables"
          :row-key="(row: BackupTableStat) => row.name"
          :max-height="260"
          :scroll-x="table.scrollX.value"
          @unstable-column-resize="table.onColumnResize"
        />
        <NButton
          v-if="!showConfirm"
          type="error"
          size="small"
          class="mt-3"
          :disabled="store.busy"
          @click="showConfirm = true"
        >
          恢复此备份
        </NButton>
        <NAlert v-else type="warning" title="确认恢复" class="mt-3">
          当前数据库将被该备份完整替换，恢复后请重新核对商品库与同步状态。
          覆盖前的数据会自动保存为安全副本，可用于回退。
          <NSpace class="mt-2" :size="8">
            <NButton type="error" size="small" :loading="store.busy" @click="void doRestore()">
              确认恢复
            </NButton>
            <NButton size="small" @click="showConfirm = false">取消</NButton>
          </NSpace>
        </NAlert>
      </div>

      <div v-if="store.restoreResult" class="mt-3 text-xs text-neutral-600">
        恢复完成。覆盖前的数据已另存为安全副本：
        <span class="font-mono">{{ store.restoreResult.safe_copy_path }}</span>
      </div>
    </section>
  </div>
</template>
