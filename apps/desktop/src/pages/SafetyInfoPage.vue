<script setup lang="ts">
import {
  NAlert,
  NButton,
  NDataTable,
  NForm,
  NFormItem,
  NInput,
  NModal,
  NPopconfirm,
  NSpace,
  NSwitch,
  NTag,
  useMessage,
} from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted, reactive, ref } from 'vue'

import type { SafetyInfoInput, SafetyInfoTemplate } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useSafetyInfoStore } from '../stores/safety-info'
import { twoLineHeader } from '../util/labels'

const store = useSafetyInfoStore()
const message = useMessage()

const showModal = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)

const form = reactive<SafetyInfoInput>({
  name: '',
  category_scope: null,
  content_pl: '',
  requires_manual_confirm: true,
})

onMounted(() => {
  void store.load()
})

const table = useResizableColumns('safety-info', {
  name: 200,
  category_scope: 160,
  content_pl: 280,
  requires_manual_confirm: 200,
  actions: 160,
})

const columns = computed<DataTableColumns<SafetyInfoTemplate>>(() => [
  { title: twoLineHeader('profile_name'), key: 'name', ...table.size('name'), ellipsis: { tooltip: true } },
  { title: twoLineHeader('category_scope'), key: 'category_scope', ...table.size('category_scope'),
    render: (row) => row.category_scope ?? '—' },
  { title: twoLineHeader('content_pl'), key: 'content_pl', ...table.size('content_pl'), ellipsis: { tooltip: true } },
  {
    title: twoLineHeader('requires_manual_confirm'),
    key: 'requires_manual_confirm',
    ...table.size('requires_manual_confirm'),
    render: (row) =>
      h(
        NTag,
        { size: 'small', type: row.requires_manual_confirm ? 'warning' : 'default' },
        { default: () => (row.requires_manual_confirm ? '需要人工确认' : '标记为不需要（仍需人工确认）') },
      ),
  },
  {
    title: '操作',
    key: 'actions',
    ...table.size('actions'),
    render: (row) =>
      h(NSpace, { size: 8 }, {
        default: () => [
          h(NButton, { size: 'small', onClick: () => openEdit(row) }, { default: () => '编辑' }),
          h(
            NPopconfirm,
            { onPositiveClick: () => void remove(row) },
            {
              trigger: () => h(NButton, { size: 'small', type: 'error', ghost: true }, { default: () => '删除' }),
              default: () => `删除安全信息模板「${row.name}」？被商品模板引用时会被拒绝。`,
            },
          ),
        ],
      }),
  },
])

function openCreate(): void {
  editingId.value = null
  Object.assign(form, { name: '', category_scope: null, content_pl: '', requires_manual_confirm: true })
  showModal.value = true
}

function openEdit(row: SafetyInfoTemplate): void {
  editingId.value = row.template_id
  Object.assign(form, {
    name: row.name,
    category_scope: row.category_scope,
    content_pl: row.content_pl,
    requires_manual_confirm: row.requires_manual_confirm,
  })
  showModal.value = true
}

async function submit(): Promise<void> {
  saving.value = true
  try {
    if (editingId.value) {
      await store.update(editingId.value, { ...form })
      message.success('安全信息模板已更新')
    } else {
      await store.create({ ...form })
      message.success('安全信息模板已创建')
    }
    showModal.value = false
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}

async function remove(row: SafetyInfoTemplate): Promise<void> {
  try {
    await store.remove(row.template_id)
    message.success('安全信息模板已删除')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace justify="space-between" align="center">
      <NSpace :size="8" align="center">
        <span class="text-lg font-semibold text-neutral-800">安全信息模板库</span>
        <span class="text-xs text-neutral-500">`requires_manual_confirm` 只存标记，商品仍需人工确认</span>
      </NSpace>
      <NSpace :size="8">
        <NButton :loading="store.loading" @click="store.load()">刷新</NButton>
        <NButton type="primary" @click="openCreate">新建模板</NButton>
      </NSpace>
    </NSpace>

    <NDataTable
      :columns="columns"
      :data="store.templates"
      :loading="store.loading"
      :row-key="(row: SafetyInfoTemplate) => row.template_id"
      :scroll-x="table.scrollX.value"
      @unstable-column-resize="table.onColumnResize"
    />

    <NModal v-model:show="showModal" preset="card" style="width: 640px" :title="editingId ? '编辑安全信息模板' : '新建安全信息模板'">
      <NForm label-placement="top">
        <NFormItem label="Nazwa szablonu：模板名称">
          <NInput v-model:value="form.name" />
        </NFormItem>
        <NFormItem label="Zakres kategorii：类目范围（可选）">
          <NInput :value="form.category_scope ?? ''" @update:value="(value: string) => (form.category_scope = value || null)" />
        </NFormItem>
        <NFormItem label="Treść informacji o bezpieczeństwie：安全信息内容">
          <NInput v-model:value="form.content_pl" type="textarea" :autosize="{ minRows: 6, maxRows: 16 }" />
        </NFormItem>
        <NFormItem label="Wymaga ręcznego potwierdzenia：需要人工确认（仅存储标记）">
          <NSwitch v-model:value="form.requires_manual_confirm" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NSpace justify="end">
          <NButton @click="showModal = false">取消</NButton>
          <NButton type="primary" :loading="saving" @click="submit">保存</NButton>
        </NSpace>
      </template>
    </NModal>
  </div>
</template>
