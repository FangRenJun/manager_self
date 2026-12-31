<script setup lang="ts">
import { formatFieldLabel } from '@allegro/core/web'
import type { ConflictLog, ConflictResolution } from '@allegro/core/web'
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonInput,
  IonPage,
} from '@ionic/vue'
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'

import { useSyncStore } from '../stores/sync'

const store = useSyncStore()
const manualValues = ref<Record<string, string>>({})

onMounted(() => {
  void store.load()
})

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

async function apply(conflict: ConflictLog, resolution: ConflictResolution): Promise<void> {
  let manual: unknown
  if (resolution === 'manual') {
    const raw = (manualValues.value[conflict.conflict_id] ?? '').trim()
    if (raw.length === 0) return
    manual = coerce(raw)
  }
  await store.resolve(conflict.conflict_id, resolution, manual)
}

/** 与桌面同口径：能解析成 JSON 就按 JSON，否则当纯文本。 */
function coerce(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return raw
  }
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <div class="row-between" style="margin-bottom: 10px">
        <span class="title">冲突处理（{{ store.unresolved }}）</span>
        <RouterLink to="/sync" class="link">返回同步</RouterLink>
      </div>

      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="store.conflicts.length === 0" class="empty">没有冲突记录</p>

      <IonCard v-for="conflict in store.conflicts" :key="conflict.conflict_id">
        <IonCardContent>
          <div class="row-between">
            <span class="title">{{ formatFieldLabel(conflict.field) }}</span>
            <span class="tag">{{ conflict.status }}</span>
          </div>
          <div class="muted">{{ conflict.entity_type }} · {{ conflict.entity_id }}</div>
          <div class="row-between"><span class="muted">本机</span><span>{{ formatValue(conflict.local_value) }}</span></div>
          <div class="row-between"><span class="muted">对端</span><span>{{ formatValue(conflict.remote_value) }}</span></div>

          <template v-if="conflict.status === 'unresolved'">
            <IonInput
              v-model="manualValues[conflict.conflict_id]"
              placeholder="手动合并值（JSON 或纯文本）"
              class="ion-margin-top"
            />
            <div class="row ion-margin-top">
              <IonButton size="small" fill="outline" @click="apply(conflict, 'keep_local')">保留本机</IonButton>
              <IonButton size="small" fill="outline" @click="apply(conflict, 'keep_remote')">保留对端</IonButton>
              <IonButton size="small" @click="apply(conflict, 'manual')">手动合并</IonButton>
            </div>
          </template>
        </IonCardContent>
      </IonCard>
    </IonContent>
  </IonPage>
</template>
