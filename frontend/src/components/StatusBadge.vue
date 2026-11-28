<script setup lang="ts">
import type { ZoneStatus } from '../api/types'
defineProps<{ status: ZoneStatus }>()
</script>

<template>
  <span class="status-badge" :class="`status-${status.toLowerCase()}`">
    <span class="status-dot" />
    {{ status }}
  </span>
</template>
