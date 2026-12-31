<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'

const route = useRoute()
const active = computed(() => {
  if (route.path.startsWith('/templates')) return 'templates'
  if (route.path.startsWith('/profiles')) return 'profiles'
  if (route.path.startsWith('/safety-info')) return 'safety-info'
  if (route.path.startsWith('/import')) return 'import'
  if (route.path.startsWith('/export')) return 'export'
  if (route.path.startsWith('/pack-import')) return 'pack-import'
  if (route.path.startsWith('/sync/log')) return 'sync-log'
  if (route.path.startsWith('/sync')) return 'sync'
  if (route.path.startsWith('/backup')) return 'backup'
  if (route.path.startsWith('/products')) return 'products'
  return 'home'
})
</script>

<template>
  <div class="flex h-full flex-col bg-neutral-50">
    <header class="flex items-center gap-6 border-b border-neutral-200 bg-white px-6 py-3">
      <h1 class="text-lg font-semibold text-neutral-800">Allegro Workbench</h1>
      <nav class="flex gap-2 text-sm">
        <RouterLink
          to="/"
          class="rounded px-3 py-1"
          :class="active === 'home' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          环境概览
        </RouterLink>
        <RouterLink
          to="/products"
          class="rounded px-3 py-1"
          :class="active === 'products' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          商品库
        </RouterLink>
        <RouterLink
          to="/templates"
          class="rounded px-3 py-1"
          :class="active === 'templates' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          模板
        </RouterLink>
        <RouterLink
          to="/profiles"
          class="rounded px-3 py-1"
          :class="active === 'profiles' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          档案库
        </RouterLink>
        <RouterLink
          to="/safety-info"
          class="rounded px-3 py-1"
          :class="active === 'safety-info' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          安全信息
        </RouterLink>
        <RouterLink
          to="/import"
          class="rounded px-3 py-1"
          :class="active === 'import' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          CSV 导入
        </RouterLink>
        <RouterLink
          to="/export"
          class="rounded px-3 py-1"
          :class="active === 'export' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          导出 CSV
        </RouterLink>
        <RouterLink
          to="/pack-import"
          class="rounded px-3 py-1"
          :class="active === 'pack-import' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          离线包导入
        </RouterLink>
        <RouterLink
          to="/sync"
          class="rounded px-3 py-1"
          :class="active === 'sync' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          局域网同步
        </RouterLink>
        <RouterLink
          to="/sync/log"
          class="rounded px-3 py-1"
          :class="active === 'sync-log' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          同步日志
        </RouterLink>
        <RouterLink
          to="/backup"
          class="rounded px-3 py-1"
          :class="active === 'backup' ? 'bg-neutral-800 text-white' : 'text-neutral-600 hover:bg-neutral-100'"
        >
          备份恢复
        </RouterLink>
      </nav>
      <span class="ml-auto text-sm text-neutral-400">Phase 5</span>
    </header>
    <main class="flex-1 overflow-auto p-6">
      <RouterView />
    </main>
  </div>
</template>
