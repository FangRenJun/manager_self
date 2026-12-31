<script setup lang="ts">
import {
  NAlert,
  NButton,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NSelect,
  NSpace,
  NTag,
  NTooltip,
  useMessage,
} from 'naive-ui'
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { FIELD_POLICY_FIELD_RESTRICTIONS, FIELD_POLICY_STRATEGY_RESTRICTIONS } from '@allegro/core/constants'
import { TEMPLATE_FIELD_POLICIES } from '@allegro/core/enums'
import { formatEnumOption, formatIssueMessageByCode } from '@allegro/core/labels'
import type { ListingSettings, ProductTemplate, TemplateFieldPolicy, TemplateMatchRules, TemplateType } from '@allegro/core'

import type { TemplateInput, ValidationIssueView } from '../api'
import ListingSettingsFields from '../components/product/ListingSettingsFields.vue'
import { useProfileStore } from '../stores/profile'
import { useSafetyInfoStore } from '../stores/safety-info'
import { useTemplateStore } from '../stores/template'
import { IpcError } from '../util/ipc-result'
import { fieldLabelParts } from '../util/labels'
import { toPlainListingSettings } from '../util/ipc-payload'
import { TEMPLATE_SCOPES, formatTemplateScope, templateScopeOf } from '../util/template-scope'

const route = useRoute()
const router = useRouter()
const store = useTemplateStore()
const profiles = useProfileStore()
const safety = useSafetyInfoStore()
const message = useMessage()

const isNew = computed(() => route.name === 'template-new')
const templateId = computed(() => String(route.params.id ?? ''))

interface PolicyRow {
  field: string
  valueKind: 'text' | 'number' | 'enum'
  enumKey?: string
}

/** 字段策略分组表格的字段集合（`sygnatura` 单独放在自动编号分区）。 */
const POLICY_ROWS: PolicyRow[] = [
  { field: 'name', valueKind: 'text' },
  { field: 'description', valueKind: 'text' },
  { field: 'brand', valueKind: 'text' },
  { field: 'condition', valueKind: 'enum', enumKey: 'condition' },
  { field: 'manufacturer_code', valueKind: 'text' },
  { field: 'package_condition', valueKind: 'enum', enumKey: 'package_condition' },
  { field: 'stock', valueKind: 'number' },
  { field: 'description_language', valueKind: 'enum', enumKey: 'description_language' },
  { field: 'price', valueKind: 'text' },
  { field: 'gtin', valueKind: 'text' },
  { field: 'safety_info', valueKind: 'text' },
  { field: 'manufacturer_profile_id', valueKind: 'text' },
  { field: 'responsible_person_profile_id', valueKind: 'text' },
]

const ENUM_VALUES: Record<string, string[]> = {
  condition: ['new', 'used', 'refurbished', 'damaged'],
  package_condition: ['original', 'damaged', 'missing'],
  description_language: ['polski'],
}

const MATCH_RULE_ROWS: Array<{ key: keyof TemplateMatchRules; pl: string; zh: string }> = [
  { key: 'category_ids', pl: 'Kategorie', zh: '类目 ID' },
  { key: 'brand', pl: 'Marki', zh: '品牌' },
  { key: 'sygnatura_prefixes', pl: 'Prefiksy Sygnatury', zh: '内部标识前缀' },
  { key: 'name_keywords', pl: 'Słowa kluczowe', zh: '标题关键词' },
]

const form = reactive({
  name: '',
  template_type: 'global' as TemplateType,
  priority: 0,
  match_rules: {
    category_ids: [] as string[],
    brand: [] as string[],
    sygnatura_prefixes: [] as string[],
    name_keywords: [] as string[],
  },
  policies: {} as Record<string, TemplateFieldPolicy | undefined>,
  values: {} as Record<string, string | number | null>,
  sygnaturaPolicy: null as TemplateFieldPolicy | null,
  sygnaturaPrefix: '',
  sygnaturaDigits: 6,
  manufacturer_profile_id: null as string | null,
  responsible_person_profile_id: null as string | null,
  safety_info_template_id: null as string | null,
  listingSettings: null as ListingSettings | null,
})

const issues = ref<ValidationIssueView[]>([])
const saving = ref(false)

onMounted(async () => {
  void profiles.load()
  void safety.load()
  void store.loadCategories()
  if (!isNew.value && templateId.value) {
    await store.loadDetail(templateId.value)
    if (store.detail) fill(store.detail)
  }
})

function fill(template: ProductTemplate): void {
  form.name = template.name
  form.template_type = templateScopeOf(template.template_type)
  form.priority = template.priority
  form.match_rules = {
    category_ids: [...(template.match_rules.category_ids ?? [])],
    brand: [...(template.match_rules.brand ?? [])],
    sygnatura_prefixes: [...(template.match_rules.sygnatura_prefixes ?? [])],
    name_keywords: [...(template.match_rules.name_keywords ?? [])],
  }
  form.policies = { ...template.field_policies }
  form.sygnaturaPolicy = template.field_policies.sygnatura ?? null
  const prefix = template.defaults.sygnatura_prefix
  form.sygnaturaPrefix = typeof prefix === 'string' ? prefix : ''
  const digits = template.defaults.sygnatura_digits
  form.sygnaturaDigits = typeof digits === 'number' ? digits : 6
  form.values = {}
  for (const row of POLICY_ROWS) {
    const value = template.defaults[row.field]
    if (value !== undefined && value !== null) form.values[row.field] = value as string | number
  }
  form.manufacturer_profile_id = template.manufacturer_profile_id
  form.responsible_person_profile_id = template.responsible_person_profile_id
  form.safety_info_template_id = template.safety_info_template_id
  const listing = template.defaults.listing_settings
  form.listingSettings = listing && typeof listing === 'object' ? (listing as ListingSettings) : null
}

function policyDisabled(field: string, policy: TemplateFieldPolicy): boolean {
  const fieldRestriction = FIELD_POLICY_FIELD_RESTRICTIONS[field]
  if (fieldRestriction && !fieldRestriction.includes(policy)) return true
  const strategyRestriction = FIELD_POLICY_STRATEGY_RESTRICTIONS[policy]
  return Boolean(strategyRestriction && !strategyRestriction.includes(field))
}

function policyOptions(field: string) {
  return TEMPLATE_FIELD_POLICIES.map((policy) => ({
    label: formatEnumOption('template_field_policy', policy),
    value: policy,
    disabled: policyDisabled(field, policy),
  }))
}

function policyHint(field: string): string {
  const allowed = TEMPLATE_FIELD_POLICIES.filter((policy) => !policyDisabled(field, policy))
  return `允许策略：${allowed.map((policy) => formatEnumOption('template_field_policy', policy)).join(' / ')}`
}

function enumOptions(enumKey: string) {
  return (ENUM_VALUES[enumKey] ?? []).map((value) => ({ label: formatEnumOption(enumKey, value), value }))
}

const categoryOptions = computed(() =>
  store.categories.map((item) => ({
    label: `${item.category_id}${item.category_path ? ` · ${item.category_path}` : ''}（${item.product_count}）`,
    value: item.category_id,
  })),
)

const manufacturerOptions = computed(() =>
  profiles.manufacturers.map((profile) => ({ label: profile.name, value: profile.profile_id })),
)
const responsibleOptions = computed(() =>
  profiles.responsible.map((profile) => ({ label: profile.name, value: profile.profile_id })),
)
const safetyOptions = computed(() =>
  safety.templates.map((template) => ({ label: template.name, value: template.template_id })),
)

function buildInput(): TemplateInput {
  const defaults: Record<string, unknown> = {}
  const field_policies: Record<string, TemplateFieldPolicy> = {}

  for (const row of POLICY_ROWS) {
    const policy = form.policies[row.field]
    if (!policy) continue
    field_policies[row.field] = policy
    if (policy !== 'default_value') continue
    const value = form.values[row.field]
    if (value === undefined || value === null || value === '') continue
    defaults[row.field] = value
  }

  if (form.sygnaturaPolicy) field_policies.sygnatura = form.sygnaturaPolicy
  if (form.sygnaturaPrefix.trim().length > 0) defaults.sygnatura_prefix = form.sygnaturaPrefix.trim()
  defaults.sygnatura_digits = form.sygnaturaDigits
  if (form.listingSettings) {
    defaults.listing_settings = toPlainListingSettings(form.listingSettings)
    field_policies.listing_settings = 'default_value'
  }

  const match_rules: TemplateMatchRules = {}
  for (const row of MATCH_RULE_ROWS) {
    const values = form.match_rules[row.key]
    if (values.length > 0) match_rules[row.key] = values
  }

  return {
    name: form.name.trim(),
    template_type: form.template_type,
    priority: form.priority,
    match_rules,
    defaults,
    category_defaults: {},
    field_policies,
    manufacturer_profile_id: form.manufacturer_profile_id,
    responsible_person_profile_id: form.responsible_person_profile_id,
    safety_info_template_id: form.safety_info_template_id,
  }
}

async function save(): Promise<void> {
  saving.value = true
  issues.value = []
  try {
    const input = buildInput()
    if (isNew.value) {
      const created = await store.create(input)
      message.success(`模板已创建（v${created.version}）`)
      await router.replace(`/templates/${created.template_id}/edit`)
      return
    }
    const next = await store.update(templateId.value, input)
    message.success(`已保存（v${next.version}）`)
    await router.replace('/templates')
  } catch (error) {
    if (error instanceof IpcError) issues.value = error.issues
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}

function cancel(): void {
  router.push('/templates')
}
</script>

<template>
  <div class="mx-auto max-w-5xl pb-24">
    <div class="mb-4 flex items-center justify-between">
      <NSpace align="center" :size="10">
        <h2 class="text-lg font-semibold text-neutral-800">{{ isNew ? '新建模板' : '编辑模板' }}</h2>
        <NTag v-if="store.detail && !isNew" size="small">v{{ store.detail.version }}</NTag>
      </NSpace>
      <NButton text @click="cancel">返回列表</NButton>
    </div>

    <NAlert v-if="issues.length > 0" type="error" class="mb-4">
      <ul class="list-disc pl-5 text-sm">
        <li v-for="(issue, index) in issues" :key="index">
          {{ formatIssueMessageByCode(issue.code as never) }}<span class="text-neutral-500">（{{ issue.message }}）</span>
        </li>
      </ul>
    </NAlert>

    <NForm label-placement="top">
      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">基本信息</h3>
        <NFormItem>
          <template #label>{{ fieldLabelParts('template_name').pl }}：{{ fieldLabelParts('template_name').zh }}</template>
          <NInput v-model:value="form.name" placeholder="如 Zabawki globalny" />
        </NFormItem>
        <NFormItem>
          <template #label>Zakres szablonu：模板作用域</template>
          <div class="w-full">
            <NSelect
              v-model:value="form.template_type"
              :options="TEMPLATE_SCOPES.map((value) => ({ label: formatTemplateScope(value), value }))"
            />
            <p class="mt-1 text-xs text-neutral-500">制造商/品牌专属请用下方「匹配规则」表达；旧数据中的 manufacturer 按通用处理。</p>
          </div>
        </NFormItem>
        <NFormItem>
          <template #label>{{ fieldLabelParts('priority').pl }}：{{ fieldLabelParts('priority').zh }}</template>
          <NInputNumber v-model:value="form.priority" :min="0" />
        </NFormItem>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">匹配规则</h3>
        <NFormItem v-for="row in MATCH_RULE_ROWS" :key="row.key">
          <template #label>{{ row.pl }}：{{ row.zh }}</template>
          <NSelect
            v-if="row.key === 'category_ids'"
            v-model:value="form.match_rules.category_ids"
            multiple
            filterable
            tag
            :options="categoryOptions"
            placeholder="从商品库出现过的类目中选择，或直接输入类目 ID"
          />
          <NSelect
            v-else
            v-model:value="form.match_rules[row.key]"
            multiple
            filterable
            tag
            :options="[]"
            placeholder="输入后回车添加"
          />
        </NFormItem>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">字段策略（分组表格）</h3>
        <p class="mb-3 text-xs text-neutral-500">不支持的策略在选项中禁用；悬停字段名可看允许策略。只有 `default_value` 会读取右侧默认值。</p>
        <table class="w-full table-fixed border-collapse text-sm">
          <thead>
            <tr class="text-left text-neutral-500">
              <th class="w-1/3 border-b border-neutral-200 py-2 pr-2">字段</th>
              <th class="w-1/3 border-b border-neutral-200 py-2 pr-2">策略</th>
              <th class="w-1/3 border-b border-neutral-200 py-2">默认值</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in POLICY_ROWS" :key="row.field">
              <td class="border-b border-neutral-100 py-2 pr-2">
                <NTooltip>
                  <template #trigger>
                    <span class="cursor-help border-b border-dotted border-neutral-400">
                      {{ fieldLabelParts(row.field).pl }}：{{ fieldLabelParts(row.field).zh }}
                    </span>
                  </template>
                  {{ policyHint(row.field) }}
                </NTooltip>
              </td>
              <td class="border-b border-neutral-100 py-2 pr-2">
                <NSelect
                  v-model:value="form.policies[row.field]"
                  clearable
                  size="small"
                  :options="policyOptions(row.field)"
                  placeholder="不设置"
                />
              </td>
              <td class="border-b border-neutral-100 py-2">
                <NInputNumber
                  v-if="row.valueKind === 'number'"
                  :value="(form.values[row.field] as number | null | undefined) ?? null"
                  size="small"
                  :min="0"
                  :disabled="form.policies[row.field] !== 'default_value'"
                  @update:value="(value: number | null) => (form.values[row.field] = value)"
                />
                <NSelect
                  v-else-if="row.valueKind === 'enum'"
                  :value="(form.values[row.field] as string | null | undefined) ?? null"
                  size="small"
                  clearable
                  :options="enumOptions(row.enumKey ?? '')"
                  :disabled="form.policies[row.field] !== 'default_value'"
                  @update:value="(value: string | null) => (form.values[row.field] = value)"
                />
                <NInput
                  v-else
                  :value="String(form.values[row.field] ?? '')"
                  size="small"
                  :disabled="form.policies[row.field] !== 'default_value'"
                  @update:value="(value: string) => (form.values[row.field] = value)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">自动编号</h3>
        <NFormItem>
          <template #label>{{ fieldLabelParts('sygnatura_prefix').pl }}：{{ fieldLabelParts('sygnatura_prefix').zh }}</template>
          <NInput v-model:value="form.sygnaturaPrefix" placeholder="如 ZB-" />
        </NFormItem>
        <NFormItem>
          <template #label>{{ fieldLabelParts('sygnatura_digits').pl }}：{{ fieldLabelParts('sygnatura_digits').zh }}</template>
          <NInputNumber v-model:value="form.sygnaturaDigits" :min="1" :max="10" />
        </NFormItem>
        <NFormItem>
          <template #label>Sygnatura：内部标识策略</template>
          <NSelect
            v-model:value="form.sygnaturaPolicy"
            clearable
            :options="policyOptions('sygnatura')"
            placeholder="不设置（保持空）"
          />
        </NFormItem>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">上架设置默认值</h3>
        <p class="mb-3 text-xs text-neutral-500">
          保存时写入 `defaults.listing_settings` 并自动把策略置为 `default_value`；CSV 不导出，随离线包与同步携带。
        </p>
        <ListingSettingsFields v-model="form.listingSettings" />
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">档案引用</h3>
        <NFormItem>
          <template #label>{{ fieldLabelParts('manufacturer_profile_id').pl }}：{{ fieldLabelParts('manufacturer_profile_id').zh }}</template>
          <NSelect v-model:value="form.manufacturer_profile_id" clearable :options="manufacturerOptions" placeholder="不引用" />
        </NFormItem>
        <NFormItem>
          <template #label>
            {{ fieldLabelParts('responsible_person_profile_id').pl }}：{{ fieldLabelParts('responsible_person_profile_id').zh }}
          </template>
          <NSelect v-model:value="form.responsible_person_profile_id" clearable :options="responsibleOptions" placeholder="不引用" />
        </NFormItem>
        <NFormItem>
          <template #label>{{ fieldLabelParts('safety_info_template_id').pl }}：{{ fieldLabelParts('safety_info_template_id').zh }}</template>
          <NSelect
            v-model:value="form.safety_info_template_id"
            clearable
            :options="safetyOptions"
            placeholder="选择安全信息模板（safety_info=prefill 时必填）"
          />
        </NFormItem>
      </section>
    </NForm>

    <div class="fixed bottom-0 left-0 right-0 border-t border-neutral-200 bg-white py-3">
      <NSpace class="mx-auto max-w-5xl" justify="end">
        <NButton @click="cancel">取消</NButton>
        <NButton type="primary" :loading="saving" @click="save">保存（版本 +1）</NButton>
      </NSpace>
    </div>
  </div>
</template>
