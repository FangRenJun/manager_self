<script setup lang="ts">
import { NButton, NForm, NFormItem, NInput, NInputNumber, NSpace } from 'naive-ui'
import { reactive } from 'vue'

import type { Product } from '@allegro/core'

import type { ProductUpdatePatch } from '../../api'
import FieldLabel from '../common/FieldLabel.vue'

const props = defineProps<{ product: Product }>()
const emit = defineEmits<{ (event: 'save', patch: ProductUpdatePatch): void; (event: 'cancel'): void }>()

const form = reactive({
  name: props.product.name,
  brand: props.product.brand,
  gtin: props.product.gtin ?? '',
  price: props.product.price,
  stock: props.product.stock,
  description: props.product.description ?? '',
  safety_info: props.product.safety_info ?? '',
  category_path: props.product.category_path ?? '',
})

function submit(): void {
  const patch: ProductUpdatePatch = {
    name: form.name,
    brand: form.brand,
    gtin: form.gtin.trim() || null,
    price: form.price,
    stock: form.stock,
    description: form.description || null,
    safety_info: form.safety_info || null,
    category_path: form.category_path || null,
  }
  emit('save', patch)
}
</script>

<template>
  <NForm label-placement="top" size="small">
    <NFormItem>
      <template #label><FieldLabel field="name" /></template>
      <NInput v-model:value="form.name" />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="category_path" /></template>
      <NInput v-model:value="form.category_path" />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="brand" /></template>
      <NInput v-model:value="form.brand" />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="price" /></template>
      <NInputNumber v-model:value="form.price" :precision="2" :min="0" />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="gtin" /></template>
      <NInput v-model:value="form.gtin" />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="stock" /></template>
      <NInputNumber v-model:value="form.stock" :min="0" />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="description" /></template>
      <NInput v-model:value="form.description" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="safety_info" /></template>
      <NInput v-model:value="form.safety_info" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" />
    </NFormItem>
    <NSpace justify="end">
      <NButton @click="emit('cancel')">取消</NButton>
      <NButton type="primary" @click="submit">保存</NButton>
    </NSpace>
  </NForm>
</template>
