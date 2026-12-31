<script setup lang="ts">
import { formatEnumOption, formatFieldLabel } from '@allegro/core/web'
import { IonBadge, IonButton, IonContent, IonPage } from '@ionic/vue'
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'

import { useTemplatesStore } from '../stores/templates'

const props = defineProps<{ id: string }>()
const store = useTemplatesStore()
const router = useRouter()

const overwrite = ref(false)
const pendingDelete = ref(false)
const previewed = ref(false)

onMounted(() => {
  void store.open(props.id)
})

const template = computed(() => store.current)
const totalApply = computed(() => store.previews.reduce((sum, item) => sum + item.applyCount, 0))

async function runPreview(): Promise<void> {
  previewed.value = false
  const ok = await store.preview(
    store.matched.map((item) => item.product_id),
    overwrite.value,
  )
  previewed.value = ok
}

async function runApply(): Promise<void> {
  await store.apply(
    store.matched.map((item) => item.product_id),
    overwrite.value,
  )
}

async function remove(): Promise<void> {
  pendingDelete.value = false
  const ok = await store.remove()
  if (ok) await router.push('/templates')
}

function actionTag(action: string): string {
  return action === 'apply' ? '写入' : action === 'keep' ? '保留' : '跳过'
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="!template" class="muted">加载中…</p>

      <template v-else>
        <div class="card stack">
          <div class="row-between">
            <h1 class="title">{{ template.name }}</h1>
            <span class="tag">{{ formatEnumOption('template_type', template.template_type) }}</span>
          </div>
          <div class="muted">优先级 {{ template.priority }} · 版本 v{{ template.version }}</div>
          <div class="row" style="margin-top: 8px">
            <RouterLink to="/templates" class="link">返回列表</RouterLink>
            <button v-if="!pendingDelete" class="link danger" type="button" @click="pendingDelete = true">删除模板</button>
            <template v-else>
              <span class="muted">确认删除该模板？</span>
              <IonButton size="small" @click="remove">确认删除</IonButton>
              <IonButton size="small" fill="outline" @click="pendingDelete = false">取消</IonButton>
            </template>
          </div>
        </div>

        <div class="card stack">
          <span class="section-title">匹配规则</span>
          <p v-if="!template.match_rules.category_ids?.length && !template.match_rules.brand?.length && !template.match_rules.sygnatura_prefixes?.length && !template.match_rules.name_keywords?.length" class="muted">
            无限制（匹配全部商品）
          </p>
          <div v-if="template.match_rules.category_ids?.length" class="row-between">
            <span class="muted">{{ formatFieldLabel('category_id') }}</span>
            <span>{{ template.match_rules.category_ids.join(', ') }}</span>
          </div>
          <div v-if="template.match_rules.brand?.length" class="row-between">
            <span class="muted">{{ formatFieldLabel('brand') }}</span>
            <span>{{ template.match_rules.brand.join(', ') }}</span>
          </div>
          <div v-if="template.match_rules.sygnatura_prefixes?.length" class="row-between">
            <span class="muted">{{ formatFieldLabel('sygnatura') }}</span>
            <span>{{ template.match_rules.sygnatura_prefixes.join(', ') }}</span>
          </div>
          <div v-if="template.match_rules.name_keywords?.length" class="row-between">
            <span class="muted">{{ formatFieldLabel('name') }}</span>
            <span>{{ template.match_rules.name_keywords.join(', ') }}</span>
          </div>
        </div>

        <div class="card stack">
          <span class="section-title">默认值（{{ Object.keys(template.defaults).length }}）</span>
          <p v-if="Object.keys(template.defaults).length === 0" class="muted">未配置默认值。</p>
          <div v-for="(value, field) in template.defaults" :key="field" class="row-between">
            <span class="muted">{{ formatFieldLabel(String(field)) }}</span>
            <span>{{ typeof value === 'object' ? JSON.stringify(value) : String(value) }}</span>
          </div>
        </div>

        <div class="card stack">
          <span class="section-title">字段策略（{{ Object.keys(template.field_policies).length }}）</span>
          <p v-if="Object.keys(template.field_policies).length === 0" class="muted">未配置字段策略。</p>
          <div v-for="(policy, field) in template.field_policies" :key="field" class="row-between">
            <span class="muted">{{ formatFieldLabel(String(field)) }}</span>
            <span>{{ formatEnumOption('template_field_policy', String(policy)) }}</span>
          </div>
        </div>

        <div class="card stack">
          <span class="section-title">应用到商品（匹配 {{ store.matched.length }} 个）</span>
          <p v-if="store.matched.length === 0" class="muted">当前没有匹配该模板规则的商品。</p>
          <label class="field-inline">
            <input v-model="overwrite" type="checkbox" />
            <span>覆盖已有值（默认仅填空）</span>
          </label>
          <div class="row">
            <IonButton size="small" :disabled="store.matched.length === 0" @click="runPreview">预览效果</IonButton>
            <IonButton size="small" fill="outline" :disabled="store.previews.length === 0" @click="runApply">执行应用</IonButton>
          </div>
          <p v-if="previewed" class="muted">共 {{ store.previews.length }} 个商品、{{ totalApply }} 处字段将写入。</p>

          <div v-if="store.summary" class="notice">
            已应用：商品 {{ store.summary.appliedProducts }} 个 / 字段 {{ store.summary.appliedFields }} 处 /
            跳过 {{ store.summary.skippedProducts }} 个
          </div>

          <div v-for="item in store.previews" :key="item.productId" class="preview-item">
            <div class="row-between">
              <RouterLink :to="`/products/${item.productId}`" class="link">{{ item.name }}</RouterLink>
              <IonBadge color="medium">{{ item.applyCount }} 处写入</IonBadge>
            </div>
            <div v-for="change in item.changes" :key="change.field" class="change-row">
              <span class="muted">{{ formatFieldLabel(change.field) }}</span>
              <span class="tag">{{ actionTag(change.action) }}</span>
              <span>{{ change.reason ?? `${String(change.currentValue ?? '—')} → ${String(change.templateValue ?? '—')}` }}</span>
            </div>
          </div>
        </div>
      </template>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.field-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
}
.preview-item {
  border-top: 1px solid #ececec;
  margin-top: 10px;
  padding-top: 8px;
}
.change-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  margin-top: 4px;
}
.danger {
  color: #eb445a;
}
</style>
