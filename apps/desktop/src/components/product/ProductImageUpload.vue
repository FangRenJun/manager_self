<script setup lang="ts">
import { NCheckbox, NModal, NSpace, NUpload, useMessage } from 'naive-ui'
import { computed, onBeforeUnmount, ref } from 'vue'

import { ASSET_ALLOWED_EXTENSIONS, MAX_ASSETS_PER_PRODUCT, MAX_ASSET_BYTES } from '@allegro/core/constants'
import type { Asset } from '@allegro/core'

import type { UploadFileInfo } from 'naive-ui'

import { useProductStore } from '../../stores/product'
import { assetSrc } from '../../util/asset-url'

/**
 * 商品图片上传（naive-ui NUpload list-type="image-card"）。
 * - 编辑模式（传 productId）：选图立即落库；删除需确认，确认后主进程移除本地文件。
 * - 新建模式（productId 为 null）：图片暂存内存，等商品创建拿到 id 后由父页面调用 uploadPending 落库。
 */
const props = defineProps<{ productId: string | null; assets: Asset[] }>()

const store = useProductStore()
const message = useMessage()

const aiGenerated = ref(false)
const needsWatermark = ref(false)

interface PendingImage {
  id: string
  file: File
  previewUrl: string
  isAiGenerated: boolean
  needsAiWatermark: boolean
}

let pendingCounter = 0
const pendingImages = ref<PendingImage[]>([])

const isPendingMode = computed(() => props.productId === null)

const fileList = computed<UploadFileInfo[]>(() => {
  if (!isPendingMode.value) {
    return props.assets.map((asset) => ({
      id: asset.asset_id,
      name: asset.file_path ? asset.file_path.split('/').pop() ?? asset.asset_id : asset.url ?? asset.asset_id,
      status: 'finished' as const,
      url: assetSrc(asset) ?? undefined,
    }))
  }
  return pendingImages.value.map((item) => ({
    id: item.id,
    name: item.file.name,
    status: 'finished' as const,
    url: item.previewUrl,
  }))
})

const liveCount = computed(() => (isPendingMode.value ? pendingImages.value.length : props.assets.length))

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

/** 选图校验：扩展名白名单、单张大小、总量上限；不合规直接拒绝，不进列表。 */
function acceptFile(file: File): boolean {
  if (!(ASSET_ALLOWED_EXTENSIONS as readonly string[]).includes(extensionOf(file.name))) {
    message.error(`不支持的图片类型：${file.name}（仅 png/jpg/jpeg/webp）`)
    return false
  }
  if (file.size > MAX_ASSET_BYTES) {
    message.error(`「${file.name}」超过 ${MAX_ASSET_BYTES / 1024 / 1024}MB 上限`)
    return false
  }
  if (liveCount.value >= MAX_ASSETS_PER_PRODUCT) {
    message.error(`每个商品最多 ${MAX_ASSETS_PER_PRODUCT} 张图片`)
    return false
  }
  return true
}

function revokePending(item: PendingImage): void {
  URL.revokeObjectURL(item.previewUrl)
}

async function handleNewFile(file: File): Promise<void> {
  if (isPendingMode.value) {
    pendingCounter += 1
    pendingImages.value = [
      ...pendingImages.value,
      {
        id: `pending-${pendingCounter}`,
        file,
        previewUrl: URL.createObjectURL(file),
        isAiGenerated: aiGenerated.value,
        needsAiWatermark: needsWatermark.value,
      },
    ]
    return
  }
  try {
    await store.addAsset(props.productId as string, file, {
      isAiGenerated: aiGenerated.value,
      needsAiWatermark: needsWatermark.value,
    })
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

function removePending(id: string): void {
  const index = pendingImages.value.findIndex((item) => item.id === id)
  if (index === -1) return
  const [removed] = pendingImages.value.splice(index, 1)
  if (removed) revokePending(removed)
  pendingImages.value = [...pendingImages.value]
}

const confirmShow = ref(false)
const confirmTarget = ref<UploadFileInfo | null>(null)

function confirmRemove(target: UploadFileInfo): void {
  confirmTarget.value = target
  confirmShow.value = true
}

async function doConfirmRemove(): Promise<void> {
  const target = confirmTarget.value
  confirmShow.value = false
  confirmTarget.value = null
  if (!target) return
  if (isPendingMode.value) {
    removePending(String(target.id))
    return
  }
  try {
    await store.removeAsset(props.productId as string, String(target.id))
    message.success('图片已删除')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

/**
 * NUpload 全受控：列表始终以 fileList（资产/暂存态）为准。
 * - 出现新项 → 校验后落库（编辑）或暂存（新建）
 * - 出现缺失项 → 用户点了卡片删除钮 → 弹确认，确认后才真正移除
 */
function onFileListUpdate(next: UploadFileInfo[]): void {
  const known = new Set(fileList.value.map((item) => String(item.id)))
  const nextIds = new Set(next.map((item) => String(item.id)))

  const removed = fileList.value.find((item) => !nextIds.has(String(item.id)))
  if (removed) {
    confirmRemove(removed)
    return
  }
  for (const item of next) {
    if (!known.has(String(item.id)) && item.file instanceof File) {
      if (acceptFile(item.file)) void handleNewFile(item.file)
    }
  }
}

/** 供父页面调用：商品创建成功后，把暂存图片逐张落库。返回成功数量。 */
async function uploadPending(productId: string): Promise<number> {
  let uploaded = 0
  let failed = 0
  for (const item of [...pendingImages.value]) {
    try {
      await store.addAsset(productId, item.file, {
        isAiGenerated: item.isAiGenerated,
        needsAiWatermark: item.needsAiWatermark,
      })
      uploaded += 1
    } catch (error) {
      failed += 1
      message.error(`图片「${item.file.name}」上传失败：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  pendingImages.value.forEach(revokePending)
  pendingImages.value = []
  if (failed > 0) message.warning(`${uploaded} 张成功，${failed} 张失败，可在编辑页重新添加`)
  return uploaded
}

function pendingCount(): number {
  return pendingImages.value.length
}

onBeforeUnmount(() => {
  pendingImages.value.forEach(revokePending)
})

defineExpose({ uploadPending, pendingCount })
</script>

<template>
  <div class="flex flex-col gap-3">
    <NSpace align="center" :size="12">
      <strong class="text-sm text-neutral-700">图片（{{ liveCount }} / {{ MAX_ASSETS_PER_PRODUCT }}）</strong>
      <NCheckbox v-model:checked="aiGenerated">AI 生成</NCheckbox>
      <NCheckbox v-model:checked="needsWatermark">需要 AI 水印</NCheckbox>
      <span class="text-xs text-neutral-500">点击 + 选择图片；仅 png/jpg/jpeg/webp，单张 ≤20MB</span>
    </NSpace>
    <NUpload
      list-type="image-card"
      accept=".png,.jpg,.jpeg,.webp"
      multiple
      :default-upload="false"
      :file-list="fileList"
      @update:file-list="onFileListUpdate"
    />
    <p v-if="isPendingMode" class="text-xs text-neutral-500">新建商品：图片暂存在本页，保存商品时一并上传入库。</p>

    <NModal
      :show="confirmShow"
      preset="dialog"
      type="warning"
      title="删除图片"
      :content="confirmTarget ? `确认删除「${confirmTarget.name}」？本地保存的图片文件将一并移除，此操作不可恢复。` : ''"
      positive-text="删除"
      negative-text="取消"
      @positive-click="doConfirmRemove"
      @negative-click="confirmShow = false"
      @mask-click="confirmShow = false"
    />
  </div>
</template>
