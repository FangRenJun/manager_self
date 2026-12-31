<script setup lang="ts">
import { IonApp, IonRouterOutlet } from '@ionic/vue'
import { RouterLink } from 'vue-router'
</script>

<template>
  <IonApp>
    <div class="app-shell">
      <header class="app-header">
        <span class="app-title">Allegro Mobile</span>
        <span class="app-hint">局域网轻客户端</span>
      </header>

      <main class="app-main">
        <IonRouterOutlet />
      </main>

      <nav class="app-nav">
        <RouterLink to="/" class="nav-item">商品</RouterLink>
        <RouterLink to="/sync" class="nav-item">同步</RouterLink>
        <RouterLink to="/pack" class="nav-item">离线包</RouterLink>
        <RouterLink to="/csv" class="nav-item">CSV</RouterLink>
        <RouterLink to="/templates" class="nav-item">模板</RouterLink>
        <RouterLink to="/catalog" class="nav-item">档案</RouterLink>
      </nav>
    </div>
  </IonApp>
</template>
