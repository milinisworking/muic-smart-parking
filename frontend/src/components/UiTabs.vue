<script setup lang="ts">
defineProps<{ items: string[] }>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <div class="ui-tabs" role="tablist">
    <button
      v-for="item in items"
      :key="item"
      type="button"
      role="tab"
      :aria-selected="model === item"
      :class="{ active: model === item }"
      @click="model = item"
    >{{ item }}</button>
  </div>
</template>
