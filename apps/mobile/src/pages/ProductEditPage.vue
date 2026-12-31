<script setup lang="ts">
import { CONDITIONS, formatEnumOption, formatFieldLabel } from '@allegro/core/web'
import {
  IonButton,
  IonContent,
  IonInput,
  IonPage,
  IonSelect,
  IonSelectOption,
  IonTextarea,
} from '@ionic/vue'
import { onMounted, reactive } from 'vue'
import { useRouter } from 'vue-router'

import { useProductsStore } from '../stores/products'

const props = defineProps<{ id: string }>()
const store = useProductsStore()
const router = useRouter()

const form = reactive({
  name: '',
  price: '',
  stock: '',
  gtin: '',
  brand: '',
  condition: 'new',
  safetyInfo: '',
  description: '',
})
const saved = reactive({ message: '' })

onMounted(async () => {
  await store.open(props.id)
  const product = store.detail?.product
  if (!product) return
  form.name = product.name
  form.price = product.price === null ? '' : product.price.toFixed(2)
  form.stock = String(product.stock)
  form.gtin = product.gtin ?? ''
  form.brand = product.brand
  form.condition = product.condition
  form.safetyInfo = product.safety_info ?? ''
  form.description = product.description ?? ''
})

async function submit(): Promise<void> {
  saved.message = ''
  const changed = await store.save({
    name: form.name,
    price: form.price === '' ? null : Number(form.price),
    stock: form.stock === '' ? 0 : Number(form.stock),
    gtin: form.gtin,
    brand: form.brand,
    condition: form.condition,
    safety_info: form.safetyInfo,
    description: form.description,
  })
  if (store.error) return
  saved.message = changed ? '已保存，变更已写入本机日志' : '没有需要保存的改动'
  if (changed) await router.push(`/products/${props.id}`)
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <div class="row-between" style="margin-bottom: 10px">
        <span class="title">编辑商品</span>
        <span class="muted">{{ store.detail?.product.sygnatura ?? '' }}</span>
      </div>

      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="saved.message" class="notice">{{ saved.message }}</p>

      <form class="stack" @submit.prevent="submit">
        <IonInput
          v-model="form.name"
          :label="formatFieldLabel('name')"
          label-placement="stacked"
          :maxlength="75"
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
        />
        <IonInput
          v-model="form.brand"
          :label="formatFieldLabel('brand')"
          label-placement="stacked"
        />
        <IonInput
          v-model="form.gtin"
          :label="formatFieldLabel('gtin')"
          label-placement="stacked"
          inputmode="numeric"
        />
        <IonSelect v-model="form.condition" :label="formatFieldLabel('condition')" label-placement="stacked">
          <IonSelectOption v-for="item in CONDITIONS" :key="item" :value="item">
            {{ formatEnumOption('condition', item) }}
          </IonSelectOption>
        </IonSelect>
        <IonTextarea
          v-model="form.safetyInfo"
          :label="formatFieldLabel('safety_info')"
          label-placement="stacked"
          :auto-grow="true"
        />
        <IonTextarea
          v-model="form.description"
          :label="formatFieldLabel('description')"
          label-placement="stacked"
          :auto-grow="true"
        />

        <div class="row">
          <IonButton button-type="submit" expand="block" :disabled="store.loading">保存</IonButton>
          <IonButton fill="outline" expand="block" @click="router.back()">取消</IonButton>
        </div>
        <p class="muted">移动端可改标题 / 价格 / 库存 / 品牌 / GTIN / 商品状况 / 安全信息 / 描述，模板与档案只读。</p>
      </form>
    </IonContent>
  </IonPage>
</template>
