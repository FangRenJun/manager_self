<script setup lang="ts">
import { formatFieldLabel } from '@allegro/core/labels'

defineProps<{ field: string }>()
</script>

<template>
  <span class="field-label">{{ formatFieldLabel(field) }}</span>
</template>

<style scoped>
.field-label {
  white-space: nowrap;
}
</style>
