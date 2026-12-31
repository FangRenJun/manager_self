<script setup lang="ts">
import { NAlert, NButton, NDataTable, NInput, NPopconfirm, NSelect, NSpace, NSwitch, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted, onUnmounted, ref } from 'vue'
import { RouterLink } from 'vue-router'

import type { SyncPeer } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useSyncStore } from '../stores/sync'

const store = useSyncStore()
const deviceName = ref('')
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null

const ASSET_MODE_OPTIONS = [
  { label: '仅元数据', value: 'metadata' },
  { label: '按需（默认）', value: 'on_demand' },
  { label: '全量', value: 'full' },
]

const STATUS_LABELS: Record<SyncPeer['sync_status'], string> = {
  idle: '空闲',
  running: '同步中',
  blocked_by_conflict: '冲突阻塞',
  success: '成功',
  failed: '失败',
}

function statusType(status: SyncPeer['sync_status']): 'default' | 'info' | 'success' | 'warning' | 'error' {
  if (status === 'success') return 'success'
  if (status === 'failed') return 'error'
  if (status === 'blocked_by_conflict') return 'warning'
  if (status === 'running') return 'info'
  return 'default'
}

const remainingSeconds = computed(() => {
  const token = store.activeToken
  if (!token) return 0
  const expires = Date.parse(token.expires_at)
  if (!Number.isFinite(expires)) return 0
  return Math.max(0, Math.ceil((expires - now.value) / 1000))
})

const remainingLabel = computed(() => {
  const seconds = remainingSeconds.value
  if (seconds <= 0) return '已过期'
  const minutes = Math.floor(seconds / 60)
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
})

const table = useResizableColumns('sync-peers', {
  peer_name: 180,
  peer_device_id: 180,
  sync_status: 110,
  last_sync_at: 200,
  last_sent_seq: 110,
  last_received_seq: 110,
  actions: 110,
})

const columns = computed<DataTableColumns<SyncPeer>>(() => [
  { title: '设备名', key: 'peer_name', ...table.size('peer_name') },
  { title: '设备 ID', key: 'peer_device_id', ...table.size('peer_device_id') },
  {
    title: '状态',
    key: 'sync_status',
    ...table.size('sync_status'),
    render: (row) =>
      h(NTag, { size: 'small', type: statusType(row.sync_status) }, { default: () => STATUS_LABELS[row.sync_status] }),
  },
  { title: '最近同步', key: 'last_sync_at', ...table.size('last_sync_at'), render: (row) => row.last_sync_at ?? '—' },
  { title: '已发送 seq', key: 'last_sent_seq', ...table.size('last_sent_seq') },
  { title: '已接收 seq', key: 'last_received_seq', ...table.size('last_received_seq') },
  {
    title: '操作',
    key: 'actions',
    ...table.size('actions'),
    render: (row) =>
      h(
        NPopconfirm,
        { onPositiveClick: () => void store.removePeer(row.peer_device_id) },
        {
          trigger: () => h(NButton, { size: 'small', type: 'error', quaternary: true }, { default: () => '移除' }),
          default: () => `移除后该设备的 token 立即失效，确认？`,
        },
      ),
  },
])

const peerKey = (row: SyncPeer): string => row.peer_device_id

async function saveName(): Promise<void> {
  await store.rename(deviceName.value)
  if (store.identity) deviceName.value = store.identity.device_name
}

onMounted(async () => {
  await store.load()
  deviceName.value = store.identity?.device_name ?? ''
  timer = setInterval(() => {
    now.value = Date.now()
  }, 1000)
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace align="center" :size="8">
      <span class="text-lg font-semibold text-neutral-800">局域网同步</span>
      <NTag size="small" type="info">Phase 5A</NTag>
      <NSpace class="ml-auto" :size="8">
        <NButton size="small" :loading="store.loading" @click="store.load()">刷新</NButton>
      </NSpace>
    </NSpace>

    <NAlert type="info">
      本机身份在 <code>app_settings['sync.identity']</code>，配对成功写入 <code>sync_state</code>；增量同步与冲突处理在 5B 提供。
    </NAlert>

    <NAlert v-if="store.blocked" type="warning">
      存在 {{ store.unresolved }} 条未解决冲突，同步已阻塞。
      <RouterLink to="/sync/conflicts" class="underline">前往处理冲突</RouterLink>
    </NAlert>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <div class="mb-3 flex items-center gap-3">
        <h2 class="text-sm font-semibold text-neutral-700">同步</h2>
        <NSelect
          :value="store.assetMode"
          size="small"
          style="width: 180px"
          :options="ASSET_MODE_OPTIONS"
          :disabled="store.busy"
          @update:value="(mode: 'metadata' | 'on_demand' | 'full') => store.setAssetMode(mode)"
        />
        <NButton
          size="small"
          type="primary"
          :loading="store.running"
          :disabled="store.blocked || store.peers.length === 0"
          @click="store.runSync()"
        >
          立即同步
        </NButton>
        <NButton size="small" tag="a">
          <RouterLink to="/sync/conflicts">冲突（{{ store.unresolved }}）</RouterLink>
        </NButton>
        <NButton size="small" tag="a">
          <RouterLink to="/sync/log">同步日志</RouterLink>
        </NButton>
      </div>

      <p v-if="store.syncResults.length === 0" class="text-xs text-neutral-500">
        尚无同步结果；需对端写入同步地址后可用（移动端配对同步时自动写入）。
      </p>
      <div v-else class="flex flex-col gap-2 text-sm">
        <div v-for="item in store.syncResults" :key="item.peer_device_id" class="rounded bg-neutral-50 p-2">
          <p class="font-medium text-neutral-800">
            {{ item.peer_name }}
            <NTag size="tiny" :type="item.ok ? (item.result?.blocked ? 'warning' : 'success') : 'error'" class="ml-1">
              {{ item.ok ? item.result?.status : '失败' }}
            </NTag>
          </p>
          <template v-if="item.ok && item.result">
            <p class="text-xs text-neutral-600">
              拉取 {{ item.result.pulled }} 条 · 推送 {{ item.result.pushed }} 条 · 应用 {{ item.result.applied }} 字段 ·
              新冲突 {{ item.result.conflicts }}
            </p>
            <p v-if="item.result.assets" class="text-xs text-neutral-600">
              图片：下载 {{ item.result.assets.downloaded }} · 已存在跳过 {{ item.result.assets.skipped_existing }} · URL-only 跳过
              {{ item.result.assets.skipped_url_only }} · 模式跳过 {{ item.result.assets.skipped_mode }} ·
              失败 {{ item.result.assets.failed.length }}
            </p>
            <p v-for="failure in item.result.assets?.failed ?? []" :key="failure.asset_id" class="text-xs text-red-500">
              {{ failure.asset_id }}：{{ failure.code }} / {{ failure.message }}
            </p>
          </template>
          <p v-else class="text-xs text-red-500">{{ item.error?.code }} / {{ item.error?.message }}</p>
        </div>
      </div>
    </section>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <h2 class="mb-3 text-sm font-semibold text-neutral-700">本机设备</h2>
      <div class="grid grid-cols-4 gap-3 text-sm">
        <div>
          <p class="text-xs text-neutral-500">设备 ID</p>
          <p class="font-mono text-neutral-800">{{ store.identity?.device_id ?? '—' }}</p>
        </div>
        <div>
          <p class="text-xs text-neutral-500">局域网地址</p>
          <p class="font-mono text-neutral-800">
            {{ store.server?.port ? `${store.server.lan_ip}:${store.server.port}` : '服务未启动' }}
          </p>
        </div>
        <div class="col-span-2">
          <p class="mb-1 text-xs text-neutral-500">设备名（可修改）</p>
          <NSpace :size="8" align="center">
            <NInput v-model:value="deviceName" size="small" :maxlength="64" style="width: 260px" />
            <NButton size="small" :loading="store.busy" @click="saveName">保存</NButton>
          </NSpace>
        </div>
      </div>
    </section>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <div class="mb-3 flex items-center gap-3">
        <h2 class="text-sm font-semibold text-neutral-700">配对</h2>
        <NTag v-if="store.activeToken" size="small" :type="remainingSeconds > 0 ? 'success' : 'warning'">
          配对码 {{ store.activeToken.token }} · 剩余 {{ remainingLabel }}
        </NTag>
        <NTag v-else size="small">未生成配对码</NTag>
        <NSpace class="ml-auto" :size="8">
          <NButton size="small" type="primary" :loading="store.busy" @click="store.generate()">
            {{ store.activeToken ? '重新生成' : '生成配对码' }}
          </NButton>
          <NButton
            v-if="store.activeToken"
            size="small"
            :disabled="store.busy"
            @click="store.revoke(store.activeToken.token)"
          >
            撤销该码
          </NButton>
          <NPopconfirm @positive-click="store.revokeAll()">
            <template #trigger>
              <NButton size="small" type="error" quaternary :disabled="store.busy">全部撤销</NButton>
            </template>
            同时作废所有未使用的配对码，确认？
          </NPopconfirm>
        </NSpace>
      </div>

      <div class="flex gap-6">
        <div class="flex h-[240px] w-[240px] items-center justify-center rounded border border-dashed border-neutral-300">
          <img v-if="store.server?.qr_data_url" :src="store.server.qr_data_url" alt="配对二维码" class="h-[240px] w-[240px]" />
          <span v-else class="px-4 text-center text-xs text-neutral-400">生成配对码后显示二维码</span>
        </div>
        <div class="flex-1 space-y-2 text-sm">
          <p class="text-xs text-neutral-500">也可以手动输入地址与配对码（移动端扫码或手输均调用 <code>POST /pair</code>）：</p>
          <p class="font-mono text-neutral-800">
            地址：{{ store.server?.port ? `${store.server.lan_ip}:${store.server.port}` : '—' }}
          </p>
          <p class="font-mono text-lg tracking-[0.3em] text-neutral-900">
            {{ store.activeToken?.token ?? '------' }}
          </p>
          <p class="break-all text-xs text-neutral-400">{{ store.server?.url || '—' }}</p>
          <NSpace align="center" :size="8" class="pt-2">
            <NSwitch :value="store.autoPull" :disabled="store.busy" @update:value="store.setAutoPull" />
            <span class="text-xs text-neutral-600">进入页面自动拉一次（默认关闭，5B 生效）</span>
          </NSpace>
        </div>
      </div>
    </section>

    <section class="rounded border border-neutral-200 bg-white p-4">
      <div class="mb-3 flex items-center gap-3">
        <h2 class="text-sm font-semibold text-neutral-700">已配对设备</h2>
        <NTag size="small">{{ store.peers.length }}</NTag>
      </div>
      <NDataTable
        :columns="columns"
        :data="store.peers"
        :row-key="peerKey"
        :loading="store.loading"
        size="small"
        :scroll-x="table.scrollX.value"
        @unstable-column-resize="table.onColumnResize"
      />
    </section>
  </div>
</template>
