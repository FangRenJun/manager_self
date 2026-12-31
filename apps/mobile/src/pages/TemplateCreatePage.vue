<script setup lang="ts">
import { TEMPLATE_FIELD_POLICIES, TEMPLATE_TYPES, formatEnumOption } from '@allegro/core/web'
import { IonButton, IonContent, IonPage } from '@ionic/vue'
import { ref } from 'vue'
import { useRouter } from 'vue-router'

import { useTemplatesStore } from '../stores/templates'

const store = useTemplatesStore()
const router = useRouter()

const name = ref('')
const templateType = ref('global')
const priority = ref('0')
const categoryIds = ref('')
const brands = ref('')
const nameKeywords = ref('')
const defaultsJson = ref('{}')
const policiesJson = ref('{}')
const showAdvanced = ref(false)

function parseList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

const jsonError = ref('')

async function submit(): Promise<void> {
  jsonError.value = ''
  let defaults: Record<string, unknown>
  let fieldPolicies: Record<string, never>
  try {
    defaults = JSON.parse(defaultsJson.value || '{}') as Record<string, unknown>
    fieldPolicies = JSON.parse(policiesJson.value || '{}') as Record<string, never>
  } catch {
    jsonError.value = '默认值 / 字段策略必须是合法 JSON 对象'
    return
  }
  const priorityNum = Number(priority.value)
  const templateId = await store.create({
    name: name.value.trim(),
    template_type: templateType.value as 'manufacturer' | 'category' | 'global',
    priority: Number.isInteger(priorityNum) && priorityNum >= 0 ? priorityNum : 0,
    match_rules: {
      category_ids: parseList(categoryIds.value),
      brand: parseList(brands.value),
      name_keywords: parseList(nameKeywords.value),
    },
    defaults,
    category_defaults: {},
    field_policies: fieldPolicies,
    manufacturer_profile_id: null,
    responsible_person_profile_id: null,
    safety_info_template_id: null,
  })
  if (templateId) await router.push(`/templates/${templateId}`)
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <span class="title">新建模板</span>
      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="jsonError" class="error">{{ jsonError }}</p>

      <div class="card stack">
        <label class="field">模板名称<input v-model="name" type="text" placeholder="例如：运动装备默认值" /></label>
        <label class="field">
          模板类型
          <select v-model="templateType">
            <option v-for="t in TEMPLATE_TYPES" :key="t" :value="t">{{ formatEnumOption('template_type', t) }}</option>
          </select>
        </label>
        <label class="field">优先级（非负整数）<input v-model="priority" type="number" inputmode="numeric" /></label>
      </div>

      <div class="card stack">
        <span class="section-title">匹配规则（逗号分隔，留空 = 不限制）</span>
        <label class="field">品牌<input v-model="brands" type="text" placeholder="例如：Merida,Kross" /></label>
        <label class="field">名称关键词<input v-model="nameKeywords" type="text" placeholder="例如：rower,kółko" /></label>
        <label class="field">类目 ID<input v-model="categoryIds" type="text" placeholder="例如：cat_123" /></label>
      </div>

      <div class="card stack">
        <div class="row-between">
          <span class="section-title">默认值与字段策略（JSON）</span>
          <button class="link-btn" type="button" @click="showAdvanced = !showAdvanced">
            {{ showAdvanced ? '收起' : '展开' }}
          </button>
        </div>
        <template v-if="showAdvanced">
          <p class="muted">
            默认值可用键：标题 / 品牌 / 商品状况 / 库存 / 描述 / 描述语言 / 上架设置 / 编号前缀 / 编号位数等；
            价格、GTIN、内部标识与安全信息禁止写入。字段策略取值：
            <span v-for="p in TEMPLATE_FIELD_POLICIES" :key="p" class="tag-inline">{{ formatEnumOption('template_field_policy', p) }}</span>
          </p>
          <label class="field">defaults（JSON 对象）<textarea v-model="defaultsJson" rows="5" placeholder='{"brand":"Merida","stock":1}' /></label>
          <label class="field">field_policies（JSON 对象）<textarea v-model="policiesJson" rows="5" placeholder='{"brand":"default_value","stock":"default_value"}' /></label>
        </template>
      </div>

      <div class="row" style="margin-top: 12px">
        <IonButton @click="submit">保存模板</IonButton>
        <IonButton fill="outline" @click="router.back()">取消</IonButton>
      </div>
    </IonContent>
  </IonPage>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}
.field input,
.field select,
.field textarea {
  padding: 8px;
  border: 1px solid #d7d7d7;
  border-radius: 8px;
  font-size: 14px;
}
.tag-inline {
  display: inline-block;
  margin-right: 6px;
}
.link-btn {
  border: none;
  background: none;
  color: #3880ff;
  font-size: 13px;
  cursor: pointer;
}
</style>
