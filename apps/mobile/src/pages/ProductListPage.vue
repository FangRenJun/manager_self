<script setup lang="ts">
import { PRODUCT_STATUSES, formatEnumOption } from '@allegro/core/web'
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonInput,
  IonPage,
  IonSelect,
  IonSelectOption,
} from '@ionic/vue'
import { onMounted, watch } from 'vue'
import { RouterLink } from 'vue-router'

import { useProductsStore } from '../stores/products'

const store = useProductsStore()

onMounted(() => {
  void store.load()
})

watch(
  () => store.statusFilter,
  () => {
    void store.load()
  },
)

function formatPrice(price: number | null): string {
  return price === null ? '—' : `${price.toFixed(2)} zł`
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <div class="stack">
        <IonInput
          v-model="store.query"
          label="搜索标题 / 货号 / 品牌"
          label-placement="stacked"
          placeholder="关键词"
          @keyup.enter="store.load()"
        />
        <IonSelect
          v-model="store.statusFilter"
          label="状态筛选"
          label-placement="stacked"
          placeholder="全部状态"
        >
          <IonSelectOption :value="null">全部状态</IonSelectOption>
          <IonSelectOption v-for="status in PRODUCT_STATUSES" :key="status" :value="status">
            {{ formatEnumOption('product_status', status) }}
          </IonSelectOption>
        </IonSelect>
        <div class="row">
          <IonButton size="small" @click="store.load()">刷新</IonButton>
          <RouterLink to="/products/new">
            <IonButton size="small" button-type="submit">新建</IonButton>
          </RouterLink>
        </div>
      </div>

      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="store.loading" class="muted">加载中…</p>
      <p v-else-if="store.items.length === 0" class="empty">暂无商品，先扫码配对桌面端同步，或直接新建。</p>

      <RouterLink
        v-for="item in store.items"
        :key="item.product_id"
        class="list-item-link"
        :to="`/products/${item.product_id}`"
      >
        <IonCard buttonable>
          <IonCardContent>
            <div class="row-between">
              <span class="title">{{ item.name }}</span>
              <span class="tag">{{ formatEnumOption('product_status', item.product_status) }}</span>
            </div>
            <div class="muted" style="margin-top: 4px">
              {{ item.sygnatura }} · {{ item.brand }} · {{ formatPrice(item.price) }} · 库存 {{ item.stock }}
            </div>
          </IonCardContent>
        </IonCard>
      </RouterLink>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.list-item-link {
  display: block;
  text-decoration: none;
  color: inherit;
}
</style>
