<script setup lang="ts">
defineProps<{
  id: string
  label: string
  type?: string
  placeholder?: string
  readonly?: boolean
  required?: boolean
}>()
const model = defineModel<string>({ required: true })
</script>

<template>
  <label class="field-label" :for="id">{{ label }}</label>
  <input
    :id="id"
    v-model="model"
    class="field-input"
    :type="type ?? 'text'"
    :placeholder="placeholder"
    :readonly="readonly"
    :required="required"
  />
</template>
