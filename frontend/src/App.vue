<script setup lang="ts">
import { useParkingStore } from './stores/parking'
import { networkOnline } from './api/client'
const store = useParkingStore()
</script>

<template>
  <div class="app-shell">
    <div v-if="!networkOnline" class="network-banner" role="status">Network connection unavailable. Retrying…</div>
    <RouterView />
    <Transition name="toast">
      <div v-if="store.toast" class="toast-message" role="status">{{ store.toast }}</div>
    </Transition>
  </div>
</template>
