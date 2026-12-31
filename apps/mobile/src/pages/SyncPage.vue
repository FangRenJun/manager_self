<script setup lang="ts">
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
const name = ref('')

onMounted(async () => {
  await store.load()
  name.value = store.identity?.device_name ?? ''
})

async function saveName(): Promise<void> {
  await store.saveDeviceName(name.value)
  await store.load()
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <div class="row-between" style="margin-bottom: 10px">
        <span class="title">同步</span>
        <RouterLink to="/pair" class="link">扫码配对</RouterLink>
      </div>

      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="store.notice" class="notice">{{ store.notice }}</p>

      <IonCard>
        <IonCardContent>
          <div class="row-between">
            <span class="muted">本机设备 ID</span>
            <span>{{ store.identity?.device_id ?? '—' }}</span>
          </div>
          <IonInput
            v-model="name"
            :maxlength="64"
            label="设备名（桌面端 peer 列表显示）"
            label-placement="stacked"
            class="ion-margin-top"
          />
          <IonButton size="small" class="ion-margin-top" :disabled="name.trim().length === 0" @click="saveName">
            保存设备名
          </IonButton>
        </IonCardContent>
      </IonCard>

      <IonCard>
        <IonCardContent>
          <div class="row-between">
            <span class="muted">未解决冲突</span>
            <RouterLink to="/sync/conflicts" class="link">{{ store.unresolved }} 条处理</RouterLink>
          </div>
          <IonButton
            class="ion-margin-top"
            expand="block"
            :disabled="store.running || store.peers.length === 0 || store.unresolved > 0"
            @click="store.syncAll()"
          >
            {{ store.running ? '同步中…' : '立即同步' }}
          </IonButton>
          <p v-if="store.unresolved > 0" class="error">存在未解决冲突，同步已阻塞。</p>
          <p v-if="store.peers.length === 0" class="muted">尚未配对桌面端，先扫码配对。</p>
        </IonCardContent>
      </IonCard>

      <template v-for="peer in store.peers" :key="peer.peer_device_id">
        <p class="section-title">{{ peer.peer_name || peer.peer_device_id }}</p>
        <IonCard>
          <IonCardContent>
            <div class="row-between"><span class="muted">状态</span><span>{{ peer.sync_status }}</span></div>
            <div class="row-between"><span class="muted">最近同步</span><span>{{ peer.last_sync_at ?? '—' }}</span></div>
            <div class="row-between"><span class="muted">已发送 / 已接收 seq</span><span>{{ peer.last_sent_seq }} / {{ peer.last_received_seq }}</span></div>
            <template v-if="store.results[peer.peer_device_id]">
              <div class="row-between">
                <span class="muted">拉取 / 推送 / 应用</span>
                <span>
                  {{ store.results[peer.peer_device_id].pulled }} /
                  {{ store.results[peer.peer_device_id].pushed }} /
                  {{ store.results[peer.peer_device_id].applied }}
                </span>
              </div>
              <div class="row-between">
                <span class="muted">冲突 / 资产</span>
                <span>
                  {{ store.results[peer.peer_device_id].conflicts }} /
                  {{ store.results[peer.peer_device_id].assets.inserted }} 新增
                </span>
              </div>
            </template>
          </IonCardContent>
        </IonCard>
      </template>
    </IonContent>
  </IonPage>
</template>
