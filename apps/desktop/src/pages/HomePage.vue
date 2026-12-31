<script setup lang="ts">
import { NAlert, NButton, NCard, NDescriptions, NDescriptionsItem, NTag } from 'naive-ui'
import { onMounted, ref } from 'vue'

import type { AppInfo } from '../api'

const info = ref<AppInfo | null>(null)
const error = ref('')
const loading = ref(false)

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    info.value = await window.allegroAPI.getAppInfo()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <div class="mx-auto flex max-w-3xl flex-col gap-4">
    <NAlert v-if="error" type="error" :show-icon="true">{{ error }}</NAlert>

    <NCard title="运行环境（app:getInfo）">
      <template #header-extra>
        <NButton size="small" :loading="loading" @click="load">刷新</NButton>
      </template>

      <NDescriptions v-if="info" :column="1" label-placement="left" bordered>
        <NDescriptionsItem label="Electron">{{ info.electron_version }}</NDescriptionsItem>
        <NDescriptionsItem label="Node">{{ info.node_version }}</NDescriptionsItem>
        <NDescriptionsItem label="Chrome">{{ info.chrome_version }}</NDescriptionsItem>
        <NDescriptionsItem label="数据库文件">{{ info.db_path }}</NDescriptionsItem>
        <NDescriptionsItem label="schema_version">{{ info.schema_version }}</NDescriptionsItem>
        <NDescriptionsItem label="表数量">{{ info.table_count }}</NDescriptionsItem>
        <NDescriptionsItem label="journal_mode">{{ info.journal_mode }}</NDescriptionsItem>
        <NDescriptionsItem label="foreign_keys">{{ info.foreign_keys }}</NDescriptionsItem>
        <NDescriptionsItem label="node:sqlite">
          <NTag :type="info.sqlite_ok ? 'success' : 'error'" size="small">
            {{ info.sqlite_ok ? '可用' : '不可用' }}
          </NTag>
        </NDescriptionsItem>
      </NDescriptions>

      <p v-else-if="!error" class="text-sm text-neutral-500">读取中…</p>
    </NCard>
  </div>
</template>
