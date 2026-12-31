<script setup lang="ts">
import { NButton, NCheckbox, NPopconfirm, NSpace, NSwitch, NTag, useMessage } from 'naive-ui'
import { ref } from 'vue'

import type { Asset } from '@allegro/core'

import { useProductStore } from '../../stores/product'
import { assetSrc } from '../../util/asset-url'
import FieldLabel from '../common/FieldLabel.vue'

const props = defineProps<{ productId: string; assets: Asset[] }>()
const store = useProductStore()
const message = useMessage()
const fileInput = ref<HTMLInputElement | null>(null)
const aiGenerated = ref(false)
const needsWatermark = ref(false)
const busy = ref(false)
const fetchingId = ref('')

async function fetchRemote(assetId: string): Promise<void> {
  fetchingId.value = assetId
  try {
    await store.fetchRemoteAsset(props.productId, assetId)
    message.success('原图已拉取')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    fetchingId.value = ''
  }
}

function pick(): void {
  fileInput.value?.click()
}

async function onFiles(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  if (files.length === 0) return
  busy.value = true
  try {
    for (const file of files) {
      await store.addAsset(props.productId, file, {
        isAiGenerated: aiGenerated.value,
        needsAiWatermark: needsWatermark.value,
      })
    }
    message.success(`已添加 ${files.length} 张图片`)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    input.value = ''
    busy.value = false
  }
}

async function move(index: number, delta: number): Promise<void> {
  const ids = props.assets.map((asset) => asset.asset_id)
  const target = index + delta
  if (target < 0 || target >= ids.length) return
  ;[ids[index], ids[target]] = [ids[target], ids[index]]
  try {
    await store.reorderAssets(props.productId, ids)
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function run(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <NSpace align="center" :size="12">
      <strong class="text-sm text-neutral-700">图片（{{ assets.length }} / 16）</strong>
      <NCheckbox v-model:checked="aiGenerated">AI 生成</NCheckbox>
      <NCheckbox v-model:checked="needsWatermark">需要 AI 水印</NCheckbox>
      <NButton size="small" :loading="busy" :disabled="assets.length >= 16" @click="pick">添加图片</NButton>
      <span class="text-xs text-neutral-500">仅 png/jpg/jpeg/webp，单张 ≤20MB</span>
      <input ref="fileInput" type="file" accept=".png,.jpg,.jpeg,.webp" multiple hidden @change="onFiles" />
    </NSpace>

    <p v-if="assets.length === 0" class="text-sm text-neutral-500">暂无图片</p>

    <div v-else class="grid grid-cols-2 gap-3">
      <div v-for="(asset, index) in assets" :key="asset.asset_id" class="rounded border border-neutral-200 p-2">
        <div class="mb-2 flex h-32 flex-col items-center justify-center gap-1 bg-neutral-100">
          <img v-if="assetSrc(asset)" :src="assetSrc(asset) ?? ''" alt="" class="max-h-32 max-w-full object-contain" />
          <span v-else class="text-xs text-neutral-400">无图源</span>
          <NButton
            v-if="!asset.file_path && asset.checksum"
            size="tiny"
            :loading="fetchingId === asset.asset_id"
            @click="fetchRemote(asset.asset_id)"
          >
            拉取原图
          </NButton>
        </div>
        <div class="mb-1 flex items-center gap-1 text-xs text-neutral-600">
          <span>排序 {{ asset.sort_order }}</span>
          <NTag v-if="asset.is_thumbnail" size="tiny" type="success">缩略图</NTag>
        </div>
        <p v-if="asset.is_ai_generated" class="text-xs text-amber-600">平台要求 AI 标记/水印</p>
        <div class="mb-2 flex items-center gap-2 text-xs">
          <FieldLabel field="is_ai_generated" />
          <NSwitch
            size="small"
            :value="asset.is_ai_generated"
            @update:value="(value: boolean) => run(() => store.updateAssetFlags(productId, asset.asset_id, value, asset.needs_ai_watermark))"
          />
          <FieldLabel field="needs_ai_watermark" />
          <NSwitch
            size="small"
            :value="asset.needs_ai_watermark"
            @update:value="(value: boolean) => run(() => store.updateAssetFlags(productId, asset.asset_id, asset.is_ai_generated, value))"
          />
        </div>
        <NSpace :size="4">
          <NButton size="tiny" :disabled="index === 0" @click="move(index, -1)">上移</NButton>
          <NButton size="tiny" :disabled="index === assets.length - 1" @click="move(index, 1)">下移</NButton>
          <NButton size="tiny" :disabled="asset.is_thumbnail" @click="run(() => store.setThumbnail(productId, asset.asset_id))">
            设为缩略图
          </NButton>
          <NPopconfirm @positive-click="run(() => store.removeAsset(productId, asset.asset_id))">
            <template #trigger>
              <NButton size="tiny" type="error">删除</NButton>
            </template>
            确认删除该图片？本地保存的图片文件将一并移除，此操作不可恢复。
          </NPopconfirm>
        </NSpace>
      </div>
    </div>
  </div>
</template>
