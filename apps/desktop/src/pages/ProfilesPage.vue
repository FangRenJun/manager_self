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
  NTabs,
  NTabPane,
  useMessage,
} from 'naive-ui'
import type { DataTableColumns } from 'naive-ui'
import { computed, h, onMounted, reactive, ref } from 'vue'

import type { ProfileInput, ProfileRecord, ProfileType } from '../api'
import { useResizableColumns } from '../composables/useResizableColumns'
import { useProfileStore } from '../stores/profile'
import { twoLineHeader } from '../util/labels'

const store = useProfileStore()
const message = useMessage()

const activeTab = ref<ProfileType>('manufacturer')
const showModal = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)

const form = reactive<ProfileInput>({
  name: '',
  address_line: '',
  postal_city: '',
  country: 'PL',
  email: '',
  phone: '',
})

onMounted(() => {
  void store.load()
})

const rows = computed(() => (activeTab.value === 'manufacturer' ? store.manufacturers : store.responsible))

const table = useResizableColumns('profiles', {
  name: 200,
  address_line: 220,
  postal_city: 160,
  country: 100,
  email: 200,
  phone: 160,
  actions: 160,
})

const columns = computed<DataTableColumns<ProfileRecord>>(() => [
  { title: twoLineHeader('profile_name'), key: 'name', ...table.size('name'), ellipsis: { tooltip: true } },
  { title: twoLineHeader('address_line'), key: 'address_line', ...table.size('address_line'), ellipsis: { tooltip: true } },
  { title: twoLineHeader('postal_city'), key: 'postal_city', ...table.size('postal_city') },
  { title: twoLineHeader('country'), key: 'country', ...table.size('country') },
  { title: twoLineHeader('email'), key: 'email', ...table.size('email'), ellipsis: { tooltip: true } },
  { title: twoLineHeader('phone'), key: 'phone', ...table.size('phone') },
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
              default: () => `删除档案「${row.name}」？被商品引用时会被拒绝。`,
            },
          ),
        ],
      }),
  },
])

function openCreate(): void {
  editingId.value = null
  Object.assign(form, { name: '', address_line: '', postal_city: '', country: 'PL', email: '', phone: '' })
  showModal.value = true
}

function openEdit(row: ProfileRecord): void {
  editingId.value = row.profile_id
  Object.assign(form, {
    name: row.name,
    address_line: row.address_line,
    postal_city: row.postal_city,
    country: row.country,
    email: row.email,
    phone: row.phone,
  })
  showModal.value = true
}

async function submit(): Promise<void> {
  saving.value = true
  try {
    if (editingId.value) {
      await store.update(activeTab.value, editingId.value, { ...form })
      message.success('档案已更新')
    } else {
      await store.create(activeTab.value, { ...form })
      message.success('档案已创建')
    }
    showModal.value = false
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  } finally {
    saving.value = false
  }
}

async function remove(row: ProfileRecord): Promise<void> {
  try {
    await store.remove(activeTab.value, row.profile_id)
    message.success('档案已删除')
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
  }
}
</script>

<template>
  <div class="mx-auto flex max-w-6xl flex-col gap-4">
    <NAlert v-if="store.error" type="error">{{ store.error }}</NAlert>

    <NSpace justify="space-between" align="center">
      <span class="text-lg font-semibold text-neutral-800">档案库</span>
      <NSpace :size="8">
        <NButton :loading="store.loading" @click="store.load()">刷新</NButton>
        <NButton type="primary" @click="openCreate">新建档案</NButton>
      </NSpace>
    </NSpace>

    <NTabs v-model:value="activeTab" type="line" animated>
      <NTabPane name="manufacturer" tab="制造商档案">
        <NDataTable
          :columns="columns"
          :data="rows"
          :loading="store.loading"
          :row-key="(row: ProfileRecord) => row.profile_id"
          :scroll-x="table.scrollX.value"
          @unstable-column-resize="table.onColumnResize"
        />
      </NTabPane>
      <NTabPane name="responsible" tab="负责人档案">
        <NDataTable
          :columns="columns"
          :data="rows"
          :loading="store.loading"
          :row-key="(row: ProfileRecord) => row.profile_id"
          :scroll-x="table.scrollX.value"
          @unstable-column-resize="table.onColumnResize"
        />
      </NTabPane>
    </NTabs>

    <NModal v-model:show="showModal" preset="card" style="width: 560px" :title="editingId ? '编辑档案' : '新建档案'">
      <NForm label-placement="top">
        <NFormItem label="Nazwa：名称">
          <NInput v-model:value="form.name" placeholder="如 Producent Sp. z o.o." />
        </NFormItem>
        <NFormItem label="Adres：地址">
          <NInput v-model:value="form.address_line" />
        </NFormItem>
        <NFormItem label="Kod i miasto：邮编与城市">
          <NInput v-model:value="form.postal_city" />
        </NFormItem>
        <NFormItem label="Kraj：国家">
          <NInput v-model:value="form.country" />
        </NFormItem>
        <NFormItem label="E-mail：邮箱">
          <NInput v-model:value="form.email" />
        </NFormItem>
        <NFormItem label="Telefon：电话">
          <NInput v-model:value="form.phone" />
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
