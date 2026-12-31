<script setup lang="ts">
import { NButton, NDrawer, NDrawerContent, NSelect, NSpace, NSpin, useMessage } from 'naive-ui'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'

import { formatEnumOption } from '@allegro/core/labels'
import type { ProductStatus } from '@allegro/core'

import type { ProductDetail, ProductUpdatePatch } from '../../api'
import { useProductStore } from '../../stores/product'
import AssetGrid from './AssetGrid.vue'
import ProductDetailContent from './ProductDetailContent.vue'
import ProductEditForm from './ProductEditForm.vue'
import SafetyInfoPanel from './SafetyInfoPanel.vue'

const props = defineProps<{ show: boolean; detail: ProductDetail | null; loading?: boolean }>()
const emit = defineEmits<{ (event: 'update:show', value: boolean): void; (event: 'changed'): void }>()

const store = useProductStore()
const router = useRouter()
const message = useMessage()
const editing = ref(false)

const statusOptions = computed(() =>
  (['draft', 'ready', 'exported', 'archived'] as const).map((value) => ({
    label: formatEnumOption('product_status', value),
    value,
  })),
)

async function run(action: () => Promise<void>, success?: string): Promise<void> {
  try {
    await action()
    if (success) message.success(success)
    emit('changed')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}

async function save(patch: ProductUpdatePatch): Promise<void> {
  if (!props.detail) return
  await run(async () => {
    await store.update(props.detail!.product.product_id, patch)
    editing.value = false
  }, '已保存')
}

async function changeStatus(value: ProductStatus): Promise<void> {
  if (!props.detail) return
  await run(() => store.setStatus(props.detail!.product.product_id, value), '状态已更新')
}

async function remove(): Promise<void> {
  if (!props.detail) return
  await run(async () => {
    await store.remove(props.detail!.product.product_id)
    emit('update:show', false)
  }, '已删除（可恢复）')
}

async function restore(): Promise<void> {
  if (!props.detail) return
  await run(() => store.restore(props.detail!.product.product_id), '已恢复')
}

async function confirmSafety(): Promise<void> {
  if (!props.detail) return
  await run(() => store.confirmSafety(props.detail!.product.product_id), '安全信息已确认')
}
</script>

<template>
  <NDrawer :show="show" :width="640" @update:show="(value: boolean) => emit('update:show', value)">
    <NDrawerContent closable>
      <template #header>
        <NSpace align="center" :size="12">
          <span>{{ detail ? detail.product.sygnatura : '商品详情' }}</span>
          <NSpace v-if="detail" :size="8">
            <NSelect
              style="width: 180px"
              size="small"
              :value="detail.product.product_status"
              :options="statusOptions"
              @update:value="changeStatus"
            />
            <NButton v-if="!editing" size="small" @click="editing = true">快速编辑</NButton>
            <NButton
              v-if="detail"
              size="small"
              @click="router.push(`/products/${detail.product.product_id}/edit`)"
            >
              全屏编辑
            </NButton>
            <NButton v-if="detail.product.deleted_at" size="small" @click="restore">恢复</NButton>
            <NButton v-else size="small" type="error" ghost @click="remove">删除</NButton>
          </NSpace>
        </NSpace>
      </template>

      <NSpin :show="loading">
        <template v-if="detail">
          <ProductEditForm
            v-if="editing"
            :product="detail.product"
            @save="save"
            @cancel="editing = false"
          />
          <div v-else class="flex flex-col gap-5">
            <ProductDetailContent :detail="detail" />
            <SafetyInfoPanel :product="detail.product" @confirm="confirmSafety" />
            <AssetGrid :product-id="detail.product.product_id" :assets="detail.assets" />
          </div>
        </template>
        <p v-else class="text-sm text-neutral-500">加载中…</p>
      </NSpin>
    </NDrawerContent>
  </NDrawer>
</template>
