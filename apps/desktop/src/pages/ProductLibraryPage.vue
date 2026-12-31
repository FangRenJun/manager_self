<script setup lang="ts">
import { NAlert, NButton, NEmpty, NSpace } from 'naive-ui'
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

import type { ProductListFilter, ProductListItem } from '../api'
import { useProductStore } from '../stores/product'
import ProductDetailDrawer from '../components/product/ProductDetailDrawer.vue'
import ProductFilters from '../components/product/ProductFilters.vue'
import ProductTable from '../components/product/ProductTable.vue'
import TemplateApplyModal from '../components/product/TemplateApplyModal.vue'

const store = useProductStore()
const router = useRouter()
const filter = ref<ProductListFilter>({ ...store.filter })
const drawerVisible = ref(false)
const checkedKeys = ref<Array<string | number>>([])
const applyVisible = ref(false)
const selectedProductIds = computed(() => checkedKeys.value.map((key) => String(key)))

let timer: ReturnType<typeof setTimeout> | null = null
watch(
  filter,
  (value) => {
    store.filter = value
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void store.loadList(), 250)
  },
  { deep: true },
)

onMounted(() => {
  void store.loadList()
})

async function openDetail(row: ProductListItem): Promise<void> {
  drawerVisible.value = true
  await store.loadDetail(row.product_id)
}

function closeDrawer(): void {
  drawerVisible.value = false
  store.closeDetail()
}
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace justify="space-between" align="center">
      <ProductFilters v-model="filter" :loading="store.loading" />
      <NSpace :size="8">
        <NButton :loading="store.loading" @click="store.loadList()">刷新</NButton>
        <NButton :disabled="selectedProductIds.length === 0" @click="applyVisible = true">
          批量应用模板{{ selectedProductIds.length > 0 ? `（${selectedProductIds.length}）` : '' }}
        </NButton>
        <NButton
          :disabled="selectedProductIds.length === 0"
          @click="router.push({ path: '/export', query: { ids: selectedProductIds.join(',') } })"
        >
          导出 CSV{{ selectedProductIds.length > 0 ? `（${selectedProductIds.length}）` : '' }}
        </NButton>
        <NButton type="primary" @click="router.push('/products/new')">新建商品</NButton>
      </NSpace>
    </NSpace>

    <NEmpty
      v-if="!store.loading && store.items.length === 0"
      description="暂无商品，可先运行 pnpm seed:dev 写入样例数据"
    />

    <ProductTable
      v-else
      :items="store.items"
      :loading="store.loading"
      :checked-row-keys="checkedKeys"
      @update:checked-row-keys="(keys: Array<string | number>) => (checkedKeys = keys)"
      @select="openDetail"
    />

    <p class="text-xs text-neutral-500">共 {{ store.total }} 条（默认不含已删除）</p>

    <TemplateApplyModal
      v-model:show="applyVisible"
      :product-ids="selectedProductIds"
      @applied="
        () => {
          checkedKeys = []
          void store.loadList()
        }
      "
    />

    <ProductDetailDrawer
      :show="drawerVisible"
      :detail="store.detail"
      :loading="store.detailLoading"
      @update:show="(value: boolean) => (value ? (drawerVisible = true) : closeDrawer())"
      @changed="store.detail && store.loadList()"
    />
  </div>
</template>
