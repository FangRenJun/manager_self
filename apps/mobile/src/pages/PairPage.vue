<script setup lang="ts">
import {
  IonButton,
  IonCard,
  IonCardContent,
  IonContent,
  IonInput,
  IonPage,
  IonTextarea,
} from '@ionic/vue'
import { onMounted, reactive } from 'vue'
import { RouterLink } from 'vue-router'

import { useSyncStore } from '../stores/sync'

const store = useSyncStore()
const form = reactive({ scan: '', address: '', code: '' })

onMounted(() => {
  void store.load()
})

async function submitScanByCamera(): Promise<void> {
  await store.pairByScan()
}

async function submitScan(): Promise<void> {
  if (await store.pair({ scan: form.scan })) form.scan = ''
}

async function submitManual(): Promise<void> {
  if (await store.pair({ address: form.address, code: form.code })) {
    form.address = ''
    form.code = ''
  }
}
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <div class="row-between" style="margin-bottom: 10px">
        <span class="title">扫码配对</span>
        <RouterLink to="/sync" class="link">去同步</RouterLink>
      </div>

      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="store.notice" class="notice">{{ store.notice }}</p>

      <IonCard v-if="store.scannerAvailable">
        <IonCardContent>
          <p class="muted" style="margin: 0">对准桌面端同步设置页的二维码</p>
          <IonButton expand="block" :disabled="store.scanning" @click="submitScanByCamera">
            {{ store.scanning ? '识别中…' : '扫一扫' }}
          </IonButton>
        </IonCardContent>
      </IonCard>
      <p v-else class="muted">当前环境不支持相机扫码，请用下面两种方式之一配对</p>

      <IonCard>
        <IonCardContent>
          <IonTextarea
            v-model="form.scan"
            label="二维码内容（allegro-sync://IP:端口?token=…&device=…）"
            label-placement="stacked"
            placeholder="用系统扫码应用识别后粘贴到这里"
            :auto-grow="true"
          />
          <IonButton
            expand="block"
            class="ion-margin-top"
            :disabled="form.scan.trim().length === 0"
            @click="submitScan"
          >
            用二维码内容配对
          </IonButton>
        </IonCardContent>
      </IonCard>

      <IonCard>
        <IonCardContent>
          <p class="muted" style="margin: 0">或手输桌面端配对页显示的「IP:端口」与 6 位配对码</p>
          <IonInput
            v-model="form.address"
            label="桌面地址"
            label-placement="stacked"
            placeholder="192.168.1.20:9527"
            class="ion-margin-top"
          />
          <IonInput
            v-model="form.code"
            :maxlength="6"
            label="6 位配对码"
            label-placement="stacked"
            inputmode="numeric"
            placeholder="123456"
            class="ion-margin-top"
          />
          <IonButton
            expand="block"
            class="ion-margin-top"
            :disabled="form.address.trim().length === 0 || form.code.trim().length === 0"
            @click="submitManual"
          >
            手输配对
          </IonButton>
        </IonCardContent>
      </IonCard>

      <p class="section-title">已配对桌面</p>
      <div v-if="store.peers.length === 0" class="empty">还没有配对记录</div>
      <IonCard v-for="peer in store.peers" :key="peer.peer_device_id">
        <IonCardContent>
          <div class="row-between">
            <span class="title">{{ peer.peer_name || peer.peer_device_id }}</span>
            <span class="tag">{{ peer.sync_status }}</span>
          </div>
          <div class="muted" style="margin-top: 4px">
            {{ peer.peer_device_id }} ·
            {{ store.endpoints[peer.peer_device_id] ? `${store.endpoints[peer.peer_device_id].ip}:${store.endpoints[peer.peer_device_id].port}` : '无地址' }}
          </div>
        </IonCardContent>
      </IonCard>
    </IonContent>
  </IonPage>
</template>
