<script setup lang="ts">
import { NButton, NFormItem, NInput, NModal, NSpace, useMessage } from 'naive-ui'
import { reactive, ref, watch } from 'vue'

import { IpcError } from '../../util/ipc-result'

export type QuickCreateKind = 'manufacturer' | 'responsible' | 'safety'

const props = defineProps<{ show: boolean; kind: QuickCreateKind }>()
const emit = defineEmits<{
  'update:show': [value: boolean]
  created: [kind: QuickCreateKind, id: string]
}>()

const message = useMessage()
const saving = ref(false)

const form = reactive({
  name: '',
  address_line: '',
  postal_city: '',
  country: 'PL',
  email: '',
  phone: '',
  content_pl: '',
})

watch(
  () => props.show,
  (show) => {
    if (show) {
      Object.assign(form, {
        name: '',
        address_line: '',
        postal_city: '',
        country: 'PL',
        email: '',
        phone: '',
        content_pl: '',
      })
    }
  },
)

const title = () =>
  props.kind === 'manufacturer'
    ? '新建制造商档案'
    : props.kind === 'responsible'
      ? '新建负责人档案'
      : '新建安全信息模板'

async function submit(): Promise<void> {
  saving.value = true
  try {
    if (props.kind === 'safety') {
      const result = await window.allegroAPI.createSafetyInfoTemplate({
        name: form.name,
        category_scope: null,
        content_pl: form.content_pl,
        requires_manual_confirm: true,
      })
      if (!result.ok) throw new IpcError(result.code, result.message, result.issues)
      emit('created', 'safety', result.data.template_id)
    } else {
      const result = await window.allegroAPI.createProfile(props.kind, {
        name: form.name,
        address_line: form.address_line,
        postal_city: form.postal_city,
        country: form.country,
        email: form.email,
        phone: form.phone,
      })
      if (!result.ok) throw new IpcError(result.code, result.message, result.issues)
      emit('created', props.kind, result.data.profile_id)
    }
    message.success('已创建')
    emit('update:show', false)
  } catch (error) {
    message.error(error instanceof Error ? error.message : '创建失败')
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="title()"
    class="w-[520px]"
    style="width: 520px;"
    @update:show="(value: boolean) => emit('update:show', value)"
  >
    <NFormItem label="名称">
      <NInput v-model:value="form.name" placeholder="名称" />
    </NFormItem>
    <template v-if="kind === 'safety'">
      <NFormItem label="安全信息内容（波兰语）">
        <NInput v-model:value="form.content_pl" type="textarea" :autosize="{ minRows: 4, maxRows: 8 }" />
      </NFormItem>
    </template>
    <template v-else>
      <NFormItem label="街道地址">
        <NInput v-model:value="form.address_line" />
      </NFormItem>
      <NFormItem label="邮编 城市">
        <NInput v-model:value="form.postal_city" />
      </NFormItem>
      <NFormItem label="国家">
        <NInput v-model:value="form.country" placeholder="PL" />
      </NFormItem>
      <NFormItem label="邮箱">
        <NInput v-model:value="form.email" />
      </NFormItem>
      <NFormItem label="电话">
        <NInput v-model:value="form.phone" />
      </NFormItem>
    </template>
    <NSpace justify="end">
      <NButton @click="emit('update:show', false)">取消</NButton>
      <NButton type="primary" :loading="saving" :disabled="!form.name.trim()" @click="submit">保存</NButton>
    </NSpace>
  </NModal>
</template>
