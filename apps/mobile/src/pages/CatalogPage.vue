<script setup lang="ts">
import {
  IonButton,
  IonContent,
  IonPage,
} from '@ionic/vue'
import { onMounted, reactive, ref } from 'vue'

import type { ProfileType } from '../repositories/profiles'
import { useProfilesStore } from '../stores/profiles'

const store = useProfilesStore()

type FormMode = 'manufacturer' | 'responsible' | 'safety' | null

const formMode = ref<FormMode>(null)
const editingId = ref('')
const pendingDelete = ref('')
const form = reactive({
  name: '',
  address_line: '',
  postal_city: '',
  country: 'PL',
  email: '',
  phone: '',
  content_pl: '',
  requires_manual_confirm: true,
})

onMounted(() => {
  void store.load()
})

function openCreate(mode: Exclude<FormMode, null>): void {
  editingId.value = ''
  Object.assign(form, {
    name: '',
    address_line: '',
    postal_city: '',
    country: 'PL',
    email: '',
    phone: '',
    content_pl: '',
    requires_manual_confirm: true,
  })
  formMode.value = mode
}

async function submitProfile(): Promise<void> {
  const mode = formMode.value
  if (mode !== 'manufacturer' && mode !== 'responsible') return
  const input = {
    name: form.name,
    address_line: form.address_line,
    postal_city: form.postal_city,
    country: form.country,
    email: form.email,
    phone: form.phone,
  }
  const ok = editingId.value
    ? await store.update(mode as ProfileType, editingId.value, input)
    : await store.create(mode as ProfileType, input)
  if (ok) formMode.value = null
}

async function submitSafety(): Promise<void> {
  const input = {
    name: form.name,
    category_scope: null,
    content_pl: form.content_pl,
    requires_manual_confirm: form.requires_manual_confirm,
  }
  const ok = editingId.value
    ? await store.updateSafety(editingId.value, input)
    : await store.createSafety(input)
  if (ok) formMode.value = null
}

function removeProfile(type: ProfileType, profileId: string): void {
  pendingDelete.value = ''
  void store.remove(type, profileId)
}

function removeSafety(templateId: string): void {
  pendingDelete.value = ''
  void store.removeSafety(templateId)
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <span class="title">档案库</span>
      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="store.loading" class="muted">加载中…</p>

      <div v-if="formMode" class="card stack">
        <span class="section-title">
          {{ formMode === 'safety' ? (editingId ? '编辑安全信息模板' : '新建安全信息模板') : (editingId ? '编辑档案' : '新建档案') }}
        </span>
        <label class="field">名称<input v-model="form.name" type="text" placeholder="例如：Fabryka Rowerów" /></label>
        <template v-if="formMode !== 'safety'">
          <label class="field">地址<input v-model="form.address_line" type="text" /></label>
          <label class="field">邮编与城市<input v-model="form.postal_city" type="text" /></label>
          <label class="field">国家<input v-model="form.country" type="text" placeholder="PL" /></label>
          <label class="field">邮箱<input v-model="form.email" type="text" /></label>
          <label class="field">电话<input v-model="form.phone" type="text" /></label>
        </template>
        <template v-else>
          <label class="field">
            安全信息内容（波兰语）
            <textarea v-model="form.content_pl" rows="4" placeholder="Ostrzeżenie: ..." />
          </label>
          <label class="field-inline">
            <input v-model="form.requires_manual_confirm" type="checkbox" />
            <span>需要人工确认</span>
          </label>
        </template>
        <div class="row">
          <IonButton size="small" @click="formMode === 'safety' ? submitSafety() : submitProfile()">保存</IonButton>
          <IonButton size="small" fill="outline" @click="formMode = null">取消</IonButton>
        </div>
      </div>

      <div class="card stack">
        <div class="row-between">
          <span class="section-title">制造商档案（{{ store.manufacturers.length }}）</span>
          <IonButton size="small" fill="clear" @click="openCreate('manufacturer')">新增</IonButton>
        </div>
        <div v-for="profile in store.manufacturers" :key="profile.profile_id" class="profile-item">
          <div class="row-between">
            <span>{{ profile.name }}</span>
            <span class="muted">{{ profile.country }}</span>
          </div>
          <div class="muted">{{ profile.postal_city }} {{ profile.address_line }}</div>
          <div class="row">
            <button
              class="link"
              type="button"
              @click="openCreate('manufacturer'); editingId = profile.profile_id; Object.assign(form, { name: profile.name, address_line: profile.address_line, postal_city: profile.postal_city, country: profile.country, email: profile.email, phone: profile.phone })"
            >编辑</button>
            <button
              v-if="pendingDelete !== `mp:${profile.profile_id}`"
              class="link danger"
              type="button"
              @click="pendingDelete = `mp:${profile.profile_id}`"
            >删除</button>
            <template v-else>
              <span class="muted">确认删除？</span>
              <IonButton size="small" @click="removeProfile('manufacturer', profile.profile_id)">确认删除</IonButton>
              <IonButton size="small" fill="outline" @click="pendingDelete = ''">取消</IonButton>
            </template>
          </div>
        </div>
        <p v-if="store.manufacturers.length === 0" class="empty">暂无制造商档案。</p>
      </div>

      <div class="card stack">
        <div class="row-between">
          <span class="section-title">负责人档案（{{ store.responsiblePersons.length }}）</span>
          <IonButton size="small" fill="clear" @click="openCreate('responsible')">新增</IonButton>
        </div>
        <div v-for="profile in store.responsiblePersons" :key="profile.profile_id" class="profile-item">
          <div class="row-between">
            <span>{{ profile.name }}</span>
            <span class="muted">{{ profile.country }}</span>
          </div>
          <div class="muted">{{ profile.postal_city }} {{ profile.address_line }}</div>
          <div class="row">
            <button
              class="link"
              type="button"
              @click="openCreate('responsible'); editingId = profile.profile_id; Object.assign(form, { name: profile.name, address_line: profile.address_line, postal_city: profile.postal_city, country: profile.country, email: profile.email, phone: profile.phone })"
            >编辑</button>
            <button
              v-if="pendingDelete !== `rp:${profile.profile_id}`"
              class="link danger"
              type="button"
              @click="pendingDelete = `rp:${profile.profile_id}`"
            >删除</button>
            <template v-else>
              <span class="muted">确认删除？</span>
              <IonButton size="small" @click="removeProfile('responsible', profile.profile_id)">确认删除</IonButton>
              <IonButton size="small" fill="outline" @click="pendingDelete = ''">取消</IonButton>
            </template>
          </div>
        </div>
        <p v-if="store.responsiblePersons.length === 0" class="empty">暂无负责人档案。</p>
      </div>

      <div class="card stack">
        <div class="row-between">
          <span class="section-title">安全信息模板（{{ store.safetyTemplates.length }}）</span>
          <IonButton size="small" fill="clear" @click="openCreate('safety')">新增</IonButton>
        </div>
        <div v-for="template in store.safetyTemplates" :key="template.template_id" class="profile-item">
          <div class="row-between">
            <span>{{ template.name }}</span>
            <span class="muted">{{ template.requires_manual_confirm ? '需人工确认' : '免确认' }}</span>
          </div>
          <div class="muted">{{ template.content_pl }}</div>
          <div class="row">
            <button
              class="link"
              type="button"
              @click="openCreate('safety'); editingId = template.template_id; Object.assign(form, { name: template.name, content_pl: template.content_pl, requires_manual_confirm: template.requires_manual_confirm })"
            >编辑</button>
            <button
              v-if="pendingDelete !== `sit:${template.template_id}`"
              class="link danger"
              type="button"
              @click="pendingDelete = `sit:${template.template_id}`"
            >删除</button>
            <template v-else>
              <span class="muted">确认删除？</span>
              <IonButton size="small" @click="removeSafety(template.template_id)">确认删除</IonButton>
              <IonButton size="small" fill="outline" @click="pendingDelete = ''">取消</IonButton>
            </template>
          </div>
        </div>
        <p v-if="store.safetyTemplates.length === 0" class="empty">暂无安全信息模板。</p>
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
.field textarea {
  padding: 8px;
  border: 1px solid #d7d7d7;
  border-radius: 8px;
  font-size: 14px;
}
.field-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 14px;
}
.profile-item {
  border-top: 1px solid #ececec;
  padding-top: 8px;
  margin-top: 8px;
}
.danger {
  color: #eb445a;
}
</style>
