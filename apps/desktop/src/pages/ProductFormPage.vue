<script setup lang="ts">
import {
  NAlert,
  NButton,
  NCheckbox,
  NForm,
  NFormItem,
  NInput,
  NInputNumber,
  NSelect,
  NSpace,
  NTag,
  useMessage,
} from 'naive-ui'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { formatEnumOption, formatIssueMessageByCode } from '@allegro/core/labels'
import type { ListingSettings, ProductCreateInput } from '@allegro/core'

import type { ProductUpdatePatch, SafetyInfoTemplate, ValidationIssueView } from '../api'
import { useProductStore } from '../stores/product'
import { useProfileStore } from '../stores/profile'
import { useTemplateStore } from '../stores/template'
import AssetGrid from '../components/product/AssetGrid.vue'
import ProductImageUpload from '../components/product/ProductImageUpload.vue'
import ListingSettingsFields from '../components/product/ListingSettingsFields.vue'
import QuickCreateProfileModal from '../components/product/QuickCreateProfileModal.vue'
import type { QuickCreateKind } from '../components/product/QuickCreateProfileModal.vue'
import SafetyInfoPanel from '../components/product/SafetyInfoPanel.vue'
import FieldLabel from '../components/common/FieldLabel.vue'
import RichTextEditor from '../components/common/RichTextEditor.vue'
import { GPSR_DECLARATIONS, buildSafetyInfo, parseSafetyInfo } from '../util/gpsr'
import { toPlainListingSettings } from '../util/ipc-payload'

const route = useRoute()
const router = useRouter()
const store = useProductStore()
const templateStore = useTemplateStore()
const profileStore = useProfileStore()
const message = useMessage()

const isNew = computed(() => route.name === 'product-new')
const productId = computed(() => String(route.params.id ?? ''))
const detail = computed(() => store.detail)
const selectedTemplateId = ref<string | null>(null)

const templateOptions = computed(() =>
  templateStore.templates.map((template) => ({
    label: `${template.name}（v${template.version}）`,
    value: template.template_id,
  })),
)

const manufacturerOptions = computed(() =>
  profileStore.manufacturers.map((profile) => ({ label: profile.name, value: profile.profile_id })),
)
const responsibleOptions = computed(() =>
  profileStore.responsible.map((profile) => ({ label: profile.name, value: profile.profile_id })),
)

const form = reactive({
  name: '',
  category_id: '',
  category_path: '',
  offer_product_mode: 'single' as 'single' | 'multi',
  brand: '',
  condition: 'new' as 'new' | 'used' | 'refurbished' | 'damaged',
  manufacturer_code: '',
  package_condition: null as 'original' | 'damaged' | 'missing' | null,
  gtin: '',
  price: null as number | null,
  stock: 0,
  description_language: 'polski' as const,
  description: '',
  sygnatura: '',
  manufacturer_profile_id: null as string | null,
  responsible_person_profile_id: null as string | null,
})

/** GPSR 结构化录入；存储仍走 `products.safety_info` 的 JSON 字符串。 */
const gpsr = reactive({ name: '', address: '', email: '', phone: '' })
const gpsrDeclarations = reactive<Record<string, boolean>>(
  Object.fromEntries(GPSR_DECLARATIONS.map((item) => [item.key, false])),
)
const safetyMode = ref<'structured' | 'plain'>('structured')
const safetyPlainText = ref('')

/** 上架设置（配送/付款/发货地）：单 JSON 列，CSV 不导出、离线包携带。 */
const listingSettings = ref<ListingSettings | null>(null)

const quickCreate = ref<QuickCreateKind | null>(null)
const imageUpload = ref<InstanceType<typeof ProductImageUpload> | null>(null)
const safetyTemplates = ref<SafetyInfoTemplate[]>([])
const safetyTemplateOptions = computed(() =>
  safetyTemplates.value.map((item) => ({ label: item.name, value: item.template_id })),
)

async function loadSafetyTemplates(): Promise<void> {
  const result = await window.allegroAPI.listSafetyInfoTemplates()
  if (result.ok) safetyTemplates.value = result.data
}

function applySafetyTemplate(templateId: string | null): void {
  const template = safetyTemplates.value.find((item) => item.template_id === templateId)
  if (!template) return
  safetyMode.value = 'plain'
  safetyPlainText.value = template.content_pl
}

async function onQuickCreated(kind: QuickCreateKind, id: string): Promise<void> {
  if (kind === 'safety') {
    await loadSafetyTemplates()
    applySafetyTemplate(id)
    return
  }
  await profileStore.load()
  if (kind === 'manufacturer') form.manufacturer_profile_id = id
  if (kind === 'responsible') form.responsible_person_profile_id = id
}

function applySafetyInfo(value: string | null | undefined): void {
  const parsed = parseSafetyInfo(value)
  if (parsed.mode === 'structured') {
    safetyMode.value = 'structured'
    Object.assign(gpsr, parsed.structured.responsible_person)
    for (const item of GPSR_DECLARATIONS) {
      gpsrDeclarations[item.key] = parsed.structured.declarations[item.key] === true
    }
    safetyPlainText.value = ''
    return
  }
  Object.assign(gpsr, { name: '', address: '', email: '', phone: '' })
  for (const item of GPSR_DECLARATIONS) gpsrDeclarations[item.key] = false
  safetyMode.value = parsed.mode === 'plain' ? 'plain' : 'structured'
  safetyPlainText.value = parsed.mode === 'plain' ? parsed.plain : ''
}

function currentSafetyInfo(): string | null {
  if (safetyMode.value === 'plain') return safetyPlainText.value.trim() || null
  return buildSafetyInfo({ kind: 'gpsr', responsible_person: { ...gpsr }, declarations: { ...gpsrDeclarations } })
}

const selectedTemplate = computed(() =>
  templateStore.templates.find((item) => item.template_id === selectedTemplateId.value) ?? null,
)

const summary = computed(() => store.issues)
const errorCount = computed(() => summary.value.filter((issue) => issue.severity === 'error').length)

function fieldIssues(field: string): ValidationIssueView[] {
  return summary.value.filter((issue) => issue.field === field)
}

function issueText(issue: ValidationIssueView): string {
  return issue.message || formatIssueMessageByCode(issue.code as never)
}

type DetailProduct = NonNullable<typeof store.detail>['product']

function fill(value: DetailProduct): void {
  form.name = value.name
  form.category_id = value.category_id ?? ''
  form.category_path = value.category_path ?? ''
  form.offer_product_mode = value.offer_product_mode
  form.brand = value.brand
  form.condition = value.condition
  form.manufacturer_code = value.manufacturer_code ?? ''
  form.package_condition = value.package_condition
  form.gtin = value.gtin ?? ''
  form.price = value.price
  form.stock = value.stock
  form.description = value.description ?? ''
  applySafetyInfo(value.safety_info)
  listingSettings.value = value.listing_settings ?? null
  form.sygnatura = value.sygnatura
  form.manufacturer_profile_id = value.manufacturer_profile_id
  form.responsible_person_profile_id = value.responsible_person_profile_id
}

watch(
  detail,
  (value) => {
    if (value && !isNew.value) fill(value.product)
  },
  { immediate: true },
)

onMounted(async () => {
  store.issues = []
  void templateStore.load()
  void profileStore.load()
  void loadSafetyTemplates()
  if (!isNew.value && productId.value) await store.loadDetail(productId.value)
})

/** 选中模板时只填空字段：`price`/`gtin`/`sygnatura` 永不由模板填充。 */
async function applyTemplateDefaults(templateId: string | null): Promise<void> {
  const template = templateStore.templates.find((item) => item.template_id === templateId)
  if (!template) return
  const defaults = template.defaults
  const fillText = (current: string, key: string): string =>
    current.trim().length === 0 && typeof defaults[key] === 'string' ? (defaults[key] as string) : current

  form.name = fillText(form.name, 'name')
  form.category_id = fillText(form.category_id, 'category_id')
  form.category_path = fillText(form.category_path, 'category_path')
  form.brand = fillText(form.brand, 'brand')
  form.manufacturer_code = fillText(form.manufacturer_code, 'manufacturer_code')
  form.description = fillText(form.description, 'description')
  if (typeof defaults.offer_product_mode === 'string') {
    form.offer_product_mode = defaults.offer_product_mode as 'single' | 'multi'
  }
  if (typeof defaults.package_condition === 'string') {
    form.package_condition = defaults.package_condition as typeof form.package_condition
  }
  if (typeof defaults.stock === 'number') form.stock = defaults.stock
  if (listingSettings.value === null && defaults.listing_settings) {
    listingSettings.value = defaults.listing_settings as ListingSettings
  }

  if (template.field_policies.manufacturer_profile_id === 'profile_ref' && template.manufacturer_profile_id) {
    form.manufacturer_profile_id = template.manufacturer_profile_id
  }
  if (template.field_policies.responsible_person_profile_id === 'profile_ref' && template.responsible_person_profile_id) {
    form.responsible_person_profile_id = template.responsible_person_profile_id
  }

  // safety_info 预填只复制内容（按纯文本存），`safety_info_confirmed` 仍需人工确认
  if (
    template.field_policies.safety_info === 'prefill' &&
    template.safety_info_template_id &&
    currentSafetyInfo() === null
  ) {
    const result = await window.allegroAPI.getSafetyInfoTemplate(template.safety_info_template_id)
    if (result.ok && result.data) {
      safetyMode.value = 'plain'
      safetyPlainText.value = result.data.content_pl
    }
  }
}

function onTemplateChange(value: string | null): void {
  selectedTemplateId.value = value
  void applyTemplateDefaults(value)
}

function buildPatch(): ProductUpdatePatch {
  return {
    name: form.name,
    category_id: form.category_id.trim() || null,
    category_path: form.category_path || null,
    brand: form.brand,
    condition: form.condition,
    manufacturer_code: form.manufacturer_code || null,
    package_condition: form.package_condition,
    gtin: form.gtin.trim() || null,
    price: form.price,
    stock: form.stock,
    description: form.description || null,
    safety_info: currentSafetyInfo(),
    manufacturer_profile_id: form.manufacturer_profile_id,
    responsible_person_profile_id: form.responsible_person_profile_id,
    listing_settings: toPlainListingSettings(listingSettings.value),
  }
}

const saving = ref(false)

async function save(): Promise<void> {
  saving.value = true
  try {
    if (isNew.value) {
      const payload: ProductCreateInput = {
        name: form.name,
        category_id: form.category_id.trim() || null,
        category_path: form.category_path || null,
        offer_product_mode: form.offer_product_mode,
        brand: form.brand || undefined,
        condition: form.condition,
        manufacturer_code: form.manufacturer_code || null,
        package_condition: form.package_condition,
        gtin: form.gtin.trim() || null,
        price: form.price,
        stock: form.stock,
        description: form.description || null,
        description_language: form.description_language,
        safety_info: currentSafetyInfo(),
        listing_settings: toPlainListingSettings(listingSettings.value),
        sygnatura: form.sygnatura.trim() || undefined,
        manufacturer_profile_id: form.manufacturer_profile_id,
        responsible_person_profile_id: form.responsible_person_profile_id,
      }
      const id = await store.create(payload, selectedTemplateId.value)
      const uploaded = imageUpload.value ? await imageUpload.value.uploadPending(id) : 0
      message.success(uploaded > 0 ? `商品已创建（${id}），已上传 ${uploaded} 张图片` : `商品已创建（${id}）`)
      await router.replace('/products')
      return
    }
    await store.update(productId.value, buildPatch())
    message.success('已保存')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}

function cancel(): void {
  router.push('/products')
}
</script>

<template>
  <div class="mx-auto max-w-5xl pb-24">
    <div class="mb-4 flex items-center justify-between">
      <h2 class="text-lg font-semibold text-neutral-800">{{ isNew ? '新建商品' : '编辑商品' }}</h2>
      <NButton text @click="cancel">返回列表</NButton>
    </div>

    <NAlert v-if="summary.length > 0" :type="errorCount > 0 ? 'error' : 'warning'" class="mb-4">
      <p class="mb-1 text-sm font-semibold">校验问题（{{ errorCount }} 个错误 / {{ summary.length - errorCount }} 个提示）</p>
      <ul class="list-disc pl-5 text-sm">
        <li v-for="(issue, index) in summary" :key="`${issue.code}-${index}`">
          {{ issueText(issue) }}<span v-if="issue.field" class="text-neutral-500">（{{ issue.field }}）</span>
        </li>
      </ul>
    </NAlert>

    <NForm label-placement="top">
      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">模板（只读）</h3>
        <template v-if="isNew">
          <NFormItem>
            <template #label>模板：Szablon</template>
            <NSelect
              :value="selectedTemplateId"
              clearable
              :options="templateOptions"
              placeholder="可选：选中后只预填空字段（price/gtin 必须手填）"
              @update:value="onTemplateChange"
            />
          </NFormItem>
          <NSpace v-if="selectedTemplate" align="center" :size="8">
            <NTag size="small" type="info">本次使用</NTag>
            <span class="text-xs text-neutral-600">{{ selectedTemplate.name }} · v{{ selectedTemplate.version }}</span>
            <span class="text-xs text-neutral-500">模板只影响预填，保存后不回写</span>
          </NSpace>
          <p v-else-if="templateOptions.length === 0" class="text-xs text-neutral-500">暂无模板，可先到「模板」页新建。</p>
        </template>
        <p v-else class="text-sm text-neutral-500">本商品未记录创建时使用的模板（模板只用于新建预填）。</p>
      </section>
      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">类目</h3>
        <NFormItem required>
          <template #label><FieldLabel field="category_id" /></template>
          <NInput v-model:value="form.category_id" placeholder="如 259497" />
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="category_path" /></template>
          <NInput v-model:value="form.category_path" placeholder="如 Dom i Ogród/Kuchnia/Zastawy（/ 分层）" />
        </NFormItem>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">基本信息</h3>
        <NFormItem required>
          <template #label><FieldLabel field="name" /></template>
          <div class="w-full">
            <NInput v-model:value="form.name" placeholder="波兰语标题，≤75 字符" />
            <p v-for="(issue, index) in fieldIssues('name')" :key="index" class="mt-1 text-xs text-red-600">{{ issueText(issue) }}</p>
          </div>
        </NFormItem>
        <NFormItem required>
          <template #label><FieldLabel field="gtin" /></template>
          <div class="w-full">
            <NInput v-model:value="form.gtin" placeholder="必须手填（8/12/13/14 位）" />
            <p v-for="(issue, index) in fieldIssues('gtin')" :key="index" class="mt-1 text-xs text-red-600">{{ issueText(issue) }}</p>
          </div>
        </NFormItem>
        <NFormItem v-if="isNew">
          <template #label><FieldLabel field="sygnatura" /></template>
          <NInput v-model:value="form.sygnatura" placeholder="留空则按计数器自动生成，在选择模板状态下且配置了前置自定义货号前缀可不填" />
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="brand" /></template>
          <NInput v-model:value="form.brand" placeholder="留空则为 bez marki" />
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="manufacturer_code" /></template>
          <NInput v-model:value="form.manufacturer_code" placeholder="≤45 字符（CSV：MPN）" />
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="condition" /></template>
          <NSelect
            v-model:value="form.condition"
            :options="[
              { label: formatEnumOption('condition', 'new'), value: 'new' },
              { label: formatEnumOption('condition', 'used'), value: 'used' },
              { label: formatEnumOption('condition', 'refurbished'), value: 'refurbished' },
              { label: formatEnumOption('condition', 'damaged'), value: 'damaged' },
            ]"
          />
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="stock" /></template>
          <NInputNumber v-model:value="form.stock" :min="0" />
        </NFormItem>
        <NFormItem required>
          <template #label><FieldLabel field="price" /></template>
          <div class="w-full">
            <NInputNumber v-model:value="form.price" :precision="2" :min="0" placeholder="必须手填（PLN）" />
            <p v-for="(issue, index) in fieldIssues('price')" :key="index" class="mt-1 text-xs text-red-600">{{ issueText(issue) }}</p>
          </div>
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="offer_product_mode" /></template>
          <NSelect
            v-model:value="form.offer_product_mode"
            :options="[
              { label: formatEnumOption('offer_product_mode', 'single'), value: 'single' },
              { label: formatEnumOption('offer_product_mode', 'multi'), value: 'multi' },
            ]"
          />
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="package_condition" /></template>
          <NSelect
            v-model:value="form.package_condition"
            clearable
            :options="[
              { label: formatEnumOption('package_condition', 'original'), value: 'original' },
              { label: formatEnumOption('package_condition', 'damaged'), value: 'damaged' },
              { label: formatEnumOption('package_condition', 'missing'), value: 'missing' },
            ]"
          />
        </NFormItem>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">图片</h3>
        <ProductImageUpload
          v-if="isNew || detail"
          ref="imageUpload"
          :product-id="isNew ? null : detail?.product.product_id ?? null"
          :assets="detail?.assets ?? []"
        />
        <p v-else class="text-sm text-neutral-500">加载中…</p>
        <template v-if="!isNew && detail">
          <p class="mt-4 mb-2 text-xs text-neutral-500">排序与缩略图、AI 标记等管理可在商品详情中调整。</p>
          <AssetGrid :product-id="detail.product.product_id" :assets="detail.assets" />
        </template>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">类目参数</h3>
        <p class="text-sm text-neutral-500">类目参数动态区留待后续阶段（本次不渲染）。</p>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">GPSR 安全信息</h3>
        <NFormItem label="安全信息模板（预填内容）">
          <div class="flex w-full items-center gap-2">
            <NSelect
              :value="null"
              clearable
              :options="safetyTemplateOptions"
              placeholder="选择模板后复制内容（仍需人工确认）"
              class="flex-1"
              @update:value="applySafetyTemplate"
            />
            <NButton size="small" @click="quickCreate = 'safety'">新建</NButton>
          </div>
        </NFormItem>
        <NAlert v-if="safetyMode === 'plain'" type="warning" class="mb-3">
          该商品的安全信息为纯文本（旧格式）。可继续按纯文本保存，或切换为结构化填写。
          <NButton text type="primary" size="tiny" class="ml-2" @click="safetyMode = 'structured'">切换为结构化</NButton>
        </NAlert>

        <NFormItem v-if="safetyMode === 'plain'">
          <template #label><FieldLabel field="safety_info" /></template>
          <NInput v-model:value="safetyPlainText" type="textarea" :autosize="{ minRows: 3, maxRows: 8 }" />
        </NFormItem>
        <template v-else>
          <NFormItem label="负责人姓名（GPSR）">
            <NInput v-model:value="gpsr.name" placeholder="Imię i nazwisko" />
          </NFormItem>
          <NFormItem label="负责人地址（GPSR）">
            <NInput v-model:value="gpsr.address" placeholder="Ulica, kod pocztowy, miasto" />
          </NFormItem>
          <NFormItem label="负责人邮箱（GPSR）">
            <NInput v-model:value="gpsr.email" />
          </NFormItem>
          <NFormItem label="负责人电话（GPSR）">
            <NInput v-model:value="gpsr.phone" />
          </NFormItem>
          <NFormItem label="声明项（GPSR）">
            <NSpace vertical :size="6">
              <NCheckbox v-for="item in GPSR_DECLARATIONS" :key="item.key" v-model:checked="gpsrDeclarations[item.key]">
                {{ item.label }}
              </NCheckbox>
            </NSpace>
          </NFormItem>
        </template>

        <SafetyInfoPanel
          v-if="!isNew && detail"
          :product="detail.product"
          @confirm="store.confirmSafety(productId)"
        />
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">描述</h3>
        <NFormItem>
          <template #label><FieldLabel field="description_language" /></template>
          <NSelect
            v-model:value="form.description_language"
            :options="[{ label: formatEnumOption('description_language', 'polski'), value: 'polski' }]"
          />
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="description" /></template>
          <RichTextEditor v-model="form.description" class="w-full" />
        </NFormItem>
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">Dostawa i płatność：配送与付款</h3>
        <ListingSettingsFields v-model="listingSettings" />
      </section>

      <section class="mb-6 rounded border border-neutral-200 bg-white p-4">
        <h3 class="mb-3 text-sm font-semibold text-neutral-700">档案引用</h3>
        <NFormItem>
          <template #label><FieldLabel field="manufacturer_profile_id" /></template>
          <div class="flex w-full items-center gap-2">
            <NSelect
              v-model:value="form.manufacturer_profile_id"
              clearable
              :options="manufacturerOptions"
              placeholder="不引用"
              class="flex-1"
            />
            <NButton size="small" @click="quickCreate = 'manufacturer'">新建</NButton>
          </div>
        </NFormItem>
        <NFormItem>
          <template #label><FieldLabel field="responsible_person_profile_id" /></template>
          <div class="flex w-full items-center gap-2">
            <NSelect
              v-model:value="form.responsible_person_profile_id"
              clearable
              :options="responsibleOptions"
              placeholder="不引用"
              class="flex-1"
            />
            <NButton size="small" @click="quickCreate = 'responsible'">新建</NButton>
          </div>
        </NFormItem>
      </section>
    </NForm>

    <QuickCreateProfileModal
      v-if="quickCreate"
      :show="quickCreate !== null"
      :kind="quickCreate"
      @update:show="(value: boolean) => { if (!value) quickCreate = null }"
      @created="onQuickCreated"
    />

    <div class="fixed bottom-0 left-0 right-0 border-t border-neutral-200 bg-white py-3">
      <NSpace class="mx-auto max-w-5xl" justify="end">
        <NButton @click="cancel">取消</NButton>
        <NButton type="primary" :loading="saving" @click="save">保存</NButton>
      </NSpace>
    </div>
  </div>
</template>
