<script setup lang="ts">
import { NMessageProvider } from 'naive-ui'

import AppShell from './components/AppShell.vue'
</script>

<template>
  <NMessageProvider>
    <AppShell />
  </NMessageProvider>
</template>
