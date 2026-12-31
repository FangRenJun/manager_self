<script setup lang="ts">
import { canTransition, formatEnumOption, formatFieldLabel } from '@allegro/core/web'
import type { ProductStatus } from '@allegro/core/web'
import {
  IonBadge,
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonPage,
} from '@ionic/vue'
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import { useProductsStore } from '../stores/products'

const props = defineProps<{ id: string }>()
const store = useProductsStore()
const router = useRouter()

const fileInput = ref<HTMLInputElement | null>(null)
const pendingDeleteAsset = ref('')
const pendingDeleteProduct = ref(false)
const uploading = ref(false)

onMounted(() => {
  void store.open(props.id)
})

const product = computed(() => store.detail?.product ?? null)
const status = computed<ProductStatus | null>(() => product.value?.product_status ?? null)

function nextActions(current: ProductStatus | null): ProductStatus[] {
  if (!current) return []
  return (['ready', 'exported', 'archived'] as ProductStatus[]).filter((to) => canTransition(current, to))
}

function formatPrice(price: number | null): string {
  return price === null ? '—' : `${price.toFixed(2)} zł`
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function formatSize(size: number | null): string {
  if (size === null) return '—'
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(size / 1024))}KB`
}

async function onPickFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  uploading.value = true
  const buffer = await file.arrayBuffer()
  await store.uploadAsset(file.name, new Uint8Array(buffer))
  uploading.value = false
}

async function deleteAsset(assetId: string): Promise<void> {
  pendingDeleteAsset.value = ''
  await store.deleteAsset(assetId)
}

async function deleteProduct(): Promise<void> {
  pendingDeleteProduct.value = false
  const ok = await store.remove()
  if (ok) await router.push('/')
}

async function doTransition(to: ProductStatus): Promise<void> {
  await store.transition(to)
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="!store.detail" class="muted">加载中…</p>

      <template v-else-if="product">
        <IonCard>
          <IonCardContent>
            <div class="row-between">
              <h1 class="title">{{ product.name }}</h1>
              <span class="tag">{{ formatEnumOption('product_status', product.product_status) }}</span>
            </div>
            <div class="muted" style="margin-top: 4px">{{ product.sygnatura }}</div>
            <div class="row" style="margin-top: 10px">
              <RouterLink :to="`/products/${product.product_id}/edit`">
                <IonButton size="small" button-type="submit">编辑</IonButton>
              </RouterLink>
              <RouterLink to="/">
                <IonButton size="small" fill="outline" button-type="submit">返回列表</IonButton>
              </RouterLink>
            </div>
          </IonCardContent>
        </IonCard>

        <IonCard>
          <IonCardContent class="stack">
            <div class="row-between"><span class="muted">{{ formatFieldLabel('price') }}</span><span>{{ formatPrice(product.price) }}</span></div>
            <div class="row-between"><span class="muted">{{ formatFieldLabel('stock') }}</span><span>{{ product.stock }}</span></div>
            <div class="row-between"><span class="muted">{{ formatFieldLabel('brand') }}</span><span>{{ product.brand }}</span></div>
            <div class="row-between"><span class="muted">{{ formatFieldLabel('gtin') }}</span><span>{{ formatValue(product.gtin) }}</span></div>
            <div class="row-between"><span class="muted">{{ formatFieldLabel('condition') }}</span><span>{{ formatEnumOption('condition', product.condition) }}</span></div>
            <div class="row-between"><span class="muted">{{ formatFieldLabel('category_path') }}</span><span>{{ formatValue(product.category_path) }}</span></div>
            <div class="row-between"><span class="muted">{{ formatFieldLabel('safety_info_confirmed') }}</span><span>{{ product.safety_info_confirmed ? '已确认' : '未确认' }}</span></div>
            <div class="stack">
              <span class="muted">{{ formatFieldLabel('description') }}</span>
              <span>{{ formatValue(product.description) }}</span>
            </div>
            <div class="stack">
              <span class="muted">{{ formatFieldLabel('safety_info') }}</span>
              <span>{{ formatValue(product.safety_info) }}</span>
            </div>
          </IonCardContent>
        </IonCard>

        <IonCard v-if="!product.deleted_at">
          <IonCardContent>
            <p class="section-title">操作</p>
            <div class="row" style="flex-wrap: wrap; gap: 8px">
              <IonButton v-if="!product.safety_info_confirmed" size="small" @click="store.confirmSafety()">
                确认安全信息
              </IonButton>
              <IonButton
                v-for="to in nextActions(status)"
                :key="to"
                size="small"
                fill="outline"
                @click="doTransition(to)"
              >
                迁移到{{ formatEnumOption('product_status', to) }}
              </IonButton>
              <IonButton size="small" fill="outline" color="danger" @click="pendingDeleteProduct = true">
                删除商品
              </IonButton>
            </div>
            <div v-if="pendingDeleteProduct" class="row" style="margin-top: 8px; gap: 8px">
              <span class="error">确认删除该商品？删除后可由桌面端恢复。</span>
              <IonButton size="small" color="danger" @click="deleteProduct">确认删除</IonButton>
              <IonButton size="small" fill="outline" @click="pendingDeleteProduct = false">取消</IonButton>
            </div>
          </IonCardContent>
        </IonCard>

        <IonCard v-else>
          <IonCardContent>
            <p class="error">该商品已删除（墓碑），同步后桌面端可见。</p>
            <IonButton size="small" @click="store.restore()">恢复商品</IonButton>
          </IonCardContent>
        </IonCard>

        <p class="section-title">图片（{{ store.detail.assets.length }}）</p>
        <IonCard>
          <IonCardContent>
            <input
              ref="fileInput"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              style="display: none"
              @change="onPickFile"
            />
            <IonButton size="small" :disabled="uploading || product.deleted_at !== null" @click="fileInput?.click()">
              {{ uploading ? '保存中…' : '添加图片' }}
            </IonButton>
            <p class="muted" style="margin-top: 4px">支持 png/jpg/jpeg/webp，单张不超过 20MB，每个商品最多 16 张。</p>
          </IonCardContent>
        </IonCard>
        <div v-if="store.detail.assets.length === 0" class="empty">暂无本机图片。</div>
        <IonCard v-for="asset in store.detail.assets" :key="asset.asset_id">
          <IonCardContent>
            <div class="row-between">
              <span class="muted">{{ asset.asset_id }}</span>
              <IonBadge v-if="asset.is_thumbnail" color="primary">首图</IonBadge>
            </div>
            <div class="muted" style="margin-top: 2px">
              {{ asset.url ? '外部链接' : asset.file_path ?? '仅记录' }} · {{ formatSize(asset.size) }}
              · {{ asset.checksum ? `${asset.checksum.slice(0, 12)}…` : '无校验和' }}
            </div>
            <div class="row" style="margin-top: 6px; gap: 8px">
              <a v-if="asset.url" class="link" :href="asset.url" target="_blank" rel="noreferrer">
                <IonButton size="small" fill="outline" button-type="submit">打开原图</IonButton>
              </a>
              <IonButton size="small" fill="outline" color="danger" @click="pendingDeleteAsset = asset.asset_id">
                删除
              </IonButton>
            </div>
            <div v-if="pendingDeleteAsset === asset.asset_id" class="row" style="margin-top: 6px; gap: 8px">
              <span class="error">确认删除？本机图片文件将一并移除。</span>
              <IonButton size="small" color="danger" @click="deleteAsset(asset.asset_id)">确认删除</IonButton>
              <IonButton size="small" fill="outline" @click="pendingDeleteAsset = ''">取消</IonButton>
            </div>
          </IonCardContent>
        </IonCard>

        <p class="section-title">最近变更</p>
        <IonCard v-for="log in store.detail.changeLogs" :key="log.change_id">
          <IonCardContent>
            <div class="row-between">
              <span class="muted">{{ formatFieldLabel(log.field) }}</span>
              <span class="muted">{{ log.source }} · {{ log.changed_at }}</span>
            </div>
          </IonCardContent>
        </IonCard>
      </template>
    </IonContent>
  </IonPage>
</template>
