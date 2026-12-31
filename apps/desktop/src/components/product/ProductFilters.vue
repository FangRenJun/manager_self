<script setup lang="ts">
import { NInput, NSelect, NSpace } from 'naive-ui'
import { computed } from 'vue'

import { formatEnumOption } from '@allegro/core/labels'

import type { ProductListFilter } from '../../api'

const props = defineProps<{ modelValue: ProductListFilter; loading?: boolean }>()
const emit = defineEmits<{ (event: 'update:modelValue', value: ProductListFilter): void }>()

const statusOptions = computed(() => [
  { label: '全部状态', value: '' },
  ...(['draft', 'ready', 'exported', 'archived'] as const).map((value) => ({
    label: formatEnumOption('product_status', value),
    value,
  })),
])

function patch(next: Partial<ProductListFilter>): void {
  emit('update:modelValue', { ...props.modelValue, ...next })
}
</script>

<template>
  <NSpace align="center" :size="12">
    <NInput
      :value="modelValue.query ?? ''"
      placeholder="搜索 Sygnatura / 标题 / 品牌"
      clearable
      style="width: 320px"
      @update:value="(value: string) => patch({ query: value })"
    />
    <NSelect
      :value="modelValue.status ?? ''"
      :options="statusOptions"
      style="width: 220px"
      :disabled="loading"
      @update:value="(value: string) => patch({ status: value === '' ? null : (value as ProductListFilter['status']) })"
    />
  </NSpace>
</template>
