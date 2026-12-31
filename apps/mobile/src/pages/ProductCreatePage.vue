<script setup lang="ts">
import { CONDITIONS, formatEnumOption, formatFieldLabel } from '@allegro/core/web'
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonInput,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonTextarea,
} from '@ionic/vue'
import { reactive } from 'vue'
import { useRouter } from 'vue-router'

import { useProductsStore } from '../stores/products'

const store = useProductsStore()
const router = useRouter()

const form = reactive({
  name: '',
  brand: '',
  price: '',
  stock: '',
  gtin: '',
  condition: 'new',
  safetyInfo: '',
  description: '',
})

async function submit(): Promise<void> {
  const productId = await store.create({
    name: form.name.trim(),
    brand: form.brand.trim() === '' ? undefined : form.brand.trim(),
    price: form.price === '' ? undefined : Number(form.price),
    stock: form.stock === '' ? undefined : Number(form.stock),
    gtin: form.gtin.trim() === '' ? undefined : form.gtin.trim(),
    condition: form.condition as 'new' | 'used' | 'refurbished' | 'damaged',
    safety_info: form.safetyInfo.trim() === '' ? undefined : form.safetyInfo.trim(),
    description: form.description.trim() === '' ? undefined : form.description.trim(),
  })
  if (productId) await router.push(`/products/${productId}`)
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <span class="section-title">新建商品</span>
      <p class="muted">只需填标题即可入库，其余字段留空走默认值；货号由本机计数器自动分配。</p>

      <p v-if="store.error" class="error">{{ store.error }}</p>

      <form @submit.prevent="submit">
        <IonCard>
          <IonCardContent class="stack">
            <IonInput
              v-model="form.name"
              :label="formatFieldLabel('name')"
              label-placement="stacked"
              :maxlength="75"
              placeholder="商品标题"
            />
            <IonInput
              v-model="form.brand"
              :label="formatFieldLabel('brand')"
              label-placement="stacked"
              placeholder="默认 bez marki"
            />
            <IonInput
              v-model="form.price"
              :label="`${formatFieldLabel('price')}（PLN）`"
              label-placement="stacked"
              inputmode="decimal"
              placeholder="例如 199.99"
            />
            <IonInput
              v-model="form.stock"
              :label="formatFieldLabel('stock')"
              label-placement="stacked"
              inputmode="numeric"
              placeholder="0"
            />
            <IonInput
              v-model="form.gtin"
              :label="formatFieldLabel('gtin')"
              label-placement="stacked"
              inputmode="numeric"
              placeholder="8/12/13/14 位数字"
            />
            <IonSelect
              v-model="form.condition"
              :label="formatFieldLabel('condition')"
              label-placement="stacked"
            >
              <IonSelectOption v-for="item in CONDITIONS" :key="item" :value="item">
                {{ formatEnumOption('condition', item) }}
              </IonSelectOption>
            </IonSelect>
            <IonTextarea
              v-model="form.safetyInfo"
              :label="formatFieldLabel('safety_info')"
              label-placement="stacked"
              placeholder="安全信息（进入可导出前必填）"
              :auto-grow="true"
            />
            <IonTextarea
              v-model="form.description"
              :label="formatFieldLabel('description')"
              label-placement="stacked"
              placeholder="商品描述"
              :auto-grow="true"
            />
          </IonCardContent>
        </IonCard>

        <div class="row" style="margin-top: 12px">
          <IonButton button-type="submit" expand="block" :disabled="form.name.trim().length === 0 || store.loading">
            创建
          </IonButton>
          <IonButton fill="outline" expand="block" @click="router.back()">取消</IonButton>
        </div>
      </form>
    </IonContent>
  </IonPage>
</template>
