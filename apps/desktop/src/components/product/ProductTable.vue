<script setup lang="ts">
import { NDataTable, NTag } from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h } from 'vue'

import { formatEnumOption } from '@allegro/core/labels'

import type { ProductListItem } from '../../api'
import { useResizableColumns } from '../../composables/useResizableColumns'
import { DEFAULT_COLUMN_WIDTHS } from '../../util/column-widths'
import { formatDateTime } from '../../util/datetime'
import { twoLineHeader } from '../../util/labels'

defineProps<{ items: ProductListItem[]; loading?: boolean; checkedRowKeys?: Array<string | number> }>()
const emit = defineEmits<{
  (event: 'select', row: ProductListItem): void
  (event: 'update:checkedRowKeys', value: Array<string | number>): void
}>()

const { size, scrollX, onColumnResize } = useResizableColumns('products', DEFAULT_COLUMN_WIDTHS)

const header = twoLineHeader

/** 行点击打开详情；点在多选框等交互控件上时不触发。 */
function onRowClick(row: ProductListItem, event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (target?.closest('.n-checkbox, input, button, a')) return
  emit('select', row)
}

const columns = computed<DataTableColumns<ProductListItem>>(() => [
  { type: 'selection', width: 44 },
  { title: header('sygnatura'), key: 'sygnatura', ...size('sygnatura'), fixed: 'left' },
  { title: header('name'), key: 'name', ...size('name'), fixed: 'left', ellipsis: { tooltip: true } },
  { title: header('description'), key: 'description_excerpt', ...size('description_excerpt'), ellipsis: { tooltip: true } },
  { title: header('brand'), key: 'brand', ...size('brand') },
  {
    title: header('product_status'),
    key: 'product_status',
    ...size('product_status'),
    render: (row) =>
      h(NTag, { size: 'small' }, { default: () => formatEnumOption('product_status', row.product_status) }),
  },
  {
    title: header('price'),
    key: 'price',
    ...size('price'),
    render: (row) => (row.price === null ? '—' : row.price.toFixed(2)),
  },
  { title: header('stock'), key: 'stock', ...size('stock') },
  { title: header('updated_at'), key: 'updated_at', ...size('updated_at'), render: (row) => formatDateTime(row.updated_at) },
])
</script>

<template>
  <NDataTable
    :columns="columns"
    :data="items"
    :loading="loading"
    :row-key="(row: ProductListItem) => row.product_id"
    :row-props="(row: ProductListItem) => ({ style: 'cursor: pointer', onClick: (event: MouseEvent) => onRowClick(row, event) })"
    :pagination="{ pageSize: 50, showSizePicker: false }"
    :single-line="false"
    :scroll-x="scrollX"
    :checked-row-keys="checkedRowKeys ?? []"
    @update:checked-row-keys="(keys: Array<string | number>) => emit('update:checkedRowKeys', keys)"
    @unstable-column-resize="onColumnResize"
  />
</template>
