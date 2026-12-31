<script setup lang="ts">
import { NButton, NFormItem, NInput, NInputNumber, NSelect, NSpace } from 'naive-ui'
import { computed } from 'vue'

import {
  LISTING_DELIVERY_METHODS,
  LISTING_PAYMENT_METHODS,
  LISTING_RETURN_PERIODS,
  LISTING_SHIP_FROM_COUNTRIES,
  LISTING_SHIPPING_TIMES,
} from '@allegro/core/enums'
import { formatEnumOption } from '@allegro/core/labels'
import type { ListingSettings } from '@allegro/core'

import { newUlid } from '../../util/ulid'
import FieldLabel from '../common/FieldLabel.vue'

type ListKey = 'shipping_rates' | 'warehouses' | 'return_addresses'
type RateEntry = NonNullable<ListingSettings['shipping_rates']>[number]
type AddressEntry = NonNullable<ListingSettings['warehouses']>[number]

const props = defineProps<{ modelValue: ListingSettings | null }>()
const emit = defineEmits<{ 'update:modelValue': [value: ListingSettings | null] }>()

const settings = computed<ListingSettings>(() => props.modelValue ?? {})

function options(enumName: string, values: readonly string[]) {
  return values.map((value) => ({ label: formatEnumOption(enumName, value), value }))
}

function patch(next: Partial<ListingSettings>): void {
  const merged: ListingSettings = { ...settings.value, ...next }
  const isEmpty =
    !merged.delivery_method &&
    !merged.payment_method &&
    !merged.shipping_time &&
    !merged.return_period &&
    !merged.ship_from_country &&
    !merged.payment_note &&
    (merged.shipping_rates?.length ?? 0) === 0 &&
    (merged.warehouses?.length ?? 0) === 0 &&
    (merged.return_addresses?.length ?? 0) === 0
  emit('update:modelValue', isEmpty ? null : merged)
}

function addRate(): void {
  const row: RateEntry = { id: newUlid(), name: '', price: 0 }
  patch({ shipping_rates: [...(settings.value.shipping_rates ?? []), row] })
}

function addAddress(key: 'warehouses' | 'return_addresses'): void {
  const row: AddressEntry = { id: newUlid(), name: '', address_line: '', postal_city: '', country: 'PL' }
  patch({ [key]: [...(settings.value[key] ?? []), row] } as Partial<ListingSettings>)
}

function updateRate(index: number, next: Partial<RateEntry>): void {
  const rows = [...(settings.value.shipping_rates ?? [])]
  rows[index] = { ...rows[index]!, ...next }
  patch({ shipping_rates: rows })
}

function updateAddress(key: 'warehouses' | 'return_addresses', index: number, next: Partial<AddressEntry>): void {
  const rows = [...(settings.value[key] ?? [])]
  rows[index] = { ...rows[index]!, ...next }
  patch({ [key]: rows } as Partial<ListingSettings>)
}

function removeRow(key: ListKey, index: number): void {
  const rows = [...(settings.value[key] ?? [])]
  rows.splice(index, 1)
  patch({ [key]: rows } as Partial<ListingSettings>)
}
</script>

<template>
  <div class="space-y-3">
    <NFormItem>
      <template #label><FieldLabel field="listing_settings" /></template>
      <p class="text-xs text-neutral-500">仅本地记录与离线包携带；CSV 导出不含这些列，上架前请在 Allegro 后台核对。</p>
    </NFormItem>

    <NFormItem>
      <template #label><FieldLabel field="delivery_method" /></template>
      <NSelect
        :value="settings.delivery_method ?? null"
        clearable
        :options="options('listing_delivery_method', LISTING_DELIVERY_METHODS)"
        @update:value="(value: string | null) => patch({ delivery_method: value as ListingSettings['delivery_method'] })"
      />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="payment_method" /></template>
      <NSelect
        :value="settings.payment_method ?? null"
        clearable
        :options="options('listing_payment_method', LISTING_PAYMENT_METHODS)"
        @update:value="(value: string | null) => patch({ payment_method: value as ListingSettings['payment_method'] })"
      />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="shipping_time" /></template>
      <NSelect
        :value="settings.shipping_time ?? null"
        clearable
        :options="options('listing_shipping_time', LISTING_SHIPPING_TIMES)"
        @update:value="(value: string | null) => patch({ shipping_time: value as ListingSettings['shipping_time'] })"
      />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="return_period" /></template>
      <NSelect
        :value="settings.return_period ?? null"
        clearable
        :options="options('listing_return_period', LISTING_RETURN_PERIODS)"
        @update:value="(value: string | null) => patch({ return_period: value as ListingSettings['return_period'] })"
      />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="shipping_country" /></template>
      <NSelect
        :value="settings.ship_from_country ?? null"
        clearable
        :options="options('listing_ship_from_country', LISTING_SHIP_FROM_COUNTRIES)"
        @update:value="(value: string | null) => patch({ ship_from_country: value as ListingSettings['ship_from_country'] })"
      />
    </NFormItem>
    <NFormItem>
      <template #label><FieldLabel field="payment_notes" /></template>
      <NInput
        :value="settings.payment_note ?? ''"
        type="textarea"
        :autosize="{ minRows: 2, maxRows: 4 }"
        @update:value="(value: string) => patch({ payment_note: value.trim() || null })"
      />
    </NFormItem>

    <div>
      <div class="mb-2 flex items-center justify-between">
        <span class="text-sm font-medium text-neutral-700">
          <FieldLabel field="shipping_price_list" />
        </span>
        <NButton size="tiny" @click="addRate">新增费率</NButton>
      </div>
      <NSpace vertical :size="8">
        <div v-for="(row, index) in settings.shipping_rates ?? []" :key="row.id" class="flex items-center gap-2">
          <NInput
            :value="row.name"
            placeholder="名称，如 Kurier standard"
            @update:value="(value: string) => updateRate(index, { name: value })"
          />
          <NInputNumber
            :value="row.price"
            :min="0"
            :precision="2"
            placeholder="PLN"
            class="w-32"
            @update:value="(value: number | null) => updateRate(index, { price: value ?? 0 })"
          />
          <NButton size="tiny" quaternary type="error" @click="removeRow('shipping_rates', index)">删除</NButton>
        </div>
        <p v-if="(settings.shipping_rates ?? []).length === 0" class="text-xs text-neutral-500">暂无费率</p>
      </NSpace>
    </div>

    <div>
      <div class="mb-2 flex items-center justify-between">
        <span class="text-sm font-medium text-neutral-700">
          <FieldLabel field="shipping_address" />
        </span>
        <NButton size="tiny" @click="addAddress('warehouses')">新增地址</NButton>
      </div>
      <NSpace vertical :size="8">
        <div v-for="(row, index) in settings.warehouses ?? []" :key="row.id" class="space-y-1 border-b border-neutral-100 pb-2">
          <div class="flex items-center gap-2">
            <NInput
              :value="row.name"
              placeholder="名称"
              @update:value="(value: string) => updateAddress('warehouses', index, { name: value })"
            />
            <NButton size="tiny" quaternary type="error" @click="removeRow('warehouses', index)">删除</NButton>
          </div>
          <div class="flex items-center gap-2">
            <NInput
              :value="row.address_line"
              placeholder="街道"
              @update:value="(value: string) => updateAddress('warehouses', index, { address_line: value })"
            />
            <NInput
              :value="row.postal_city"
              placeholder="邮编 城市"
              @update:value="(value: string) => updateAddress('warehouses', index, { postal_city: value })"
            />
            <NInput
              :value="row.country"
              placeholder="PL"
              class="w-20"
              @update:value="(value: string) => updateAddress('warehouses', index, { country: value.toUpperCase() })"
            />
          </div>
        </div>
        <p v-if="(settings.warehouses ?? []).length === 0" class="text-xs text-neutral-500">暂无地址</p>
      </NSpace>
    </div>

    <div>
      <div class="mb-2 flex items-center justify-between">
        <span class="text-sm font-medium text-neutral-700">
          <FieldLabel field="return_address" />
        </span>
        <NButton size="tiny" @click="addAddress('return_addresses')">新增地址</NButton>
      </div>
      <NSpace vertical :size="8">
        <div v-for="(row, index) in settings.return_addresses ?? []" :key="row.id" class="space-y-1 border-b border-neutral-100 pb-2">
          <div class="flex items-center gap-2">
            <NInput
              :value="row.name"
              placeholder="名称"
              @update:value="(value: string) => updateAddress('return_addresses', index, { name: value })"
            />
            <NButton size="tiny" quaternary type="error" @click="removeRow('return_addresses', index)">删除</NButton>
          </div>
          <div class="flex items-center gap-2">
            <NInput
              :value="row.address_line"
              placeholder="街道"
              @update:value="(value: string) => updateAddress('return_addresses', index, { address_line: value })"
            />
            <NInput
              :value="row.postal_city"
              placeholder="邮编 城市"
              @update:value="(value: string) => updateAddress('return_addresses', index, { postal_city: value })"
            />
            <NInput
              :value="row.country"
              placeholder="PL"
              class="w-20"
              @update:value="(value: string) => updateAddress('return_addresses', index, { country: value.toUpperCase() })"
            />
          </div>
        </div>
        <p v-if="(settings.return_addresses ?? []).length === 0" class="text-xs text-neutral-500">暂无地址</p>
      </NSpace>
    </div>
  </div>
</template>
