<script setup lang="ts">
import { formatEnumOption, resolveTemplateOrder } from '@allegro/core/web'
import {
  IonButton,
  IonContent,
  IonPage,
} from '@ionic/vue'
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'

import { useTemplatesStore } from '../stores/templates'

const store = useTemplatesStore()

onMounted(() => {
  void store.load()
})

const ordered = computed(() => resolveTemplateOrder(store.items))
</script>

<template>
  <IonPage>
    <IonContent class="ion-padding">
      <div class="row-between">
        <span class="title">商品模板</span>
        <RouterLink to="/templates/new">
          <IonButton size="small">新建模板</IonButton>
        </RouterLink>
      </div>
      <p v-if="store.error" class="error">{{ store.error }}</p>
      <p v-if="store.loading" class="muted">加载中…</p>
      <p v-else-if="ordered.length === 0" class="empty">暂无模板，可点击「新建模板」创建。</p>

      <RouterLink
        v-for="template in ordered"
        :key="template.template_id"
        :to="`/templates/${template.template_id}`"
        class="link"
      >
        <div class="card row-between">
          <div>
            <div>{{ template.name }}</div>
            <div class="muted">优先级 {{ template.priority }} · v{{ template.version }}</div>
          </div>
          <span class="tag">{{ formatEnumOption('template_type', template.template_type) }}</span>
        </div>
      </RouterLink>
    </IonContent>
  </IonPage>
</template>
