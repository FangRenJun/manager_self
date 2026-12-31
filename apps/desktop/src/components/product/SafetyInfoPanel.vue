<script setup lang="ts">
import { NButton, NSpace, NTag } from 'naive-ui'

import type { Product } from '@allegro/core'

import FieldLabel from '../common/FieldLabel.vue'

defineProps<{ product: Product }>()
const emit = defineEmits<{ (event: 'confirm'): void }>()
</script>

<template>
  <NSpace align="center" :size="12">
    <FieldLabel field="safety_info_confirmed" />
    <NTag v-if="product.safety_info_confirmed" type="success" size="small">已确认</NTag>
    <NTag v-else type="warning" size="small">未确认</NTag>
    <NButton v-if="!product.safety_info_confirmed" size="small" type="primary" @click="emit('confirm')">
      安全信息人工确认
    </NButton>
  </NSpace>
</template>
