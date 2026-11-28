<script setup lang="ts">
withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'
  disabled?: boolean
  type?: 'button' | 'submit'
}>(), {
  variant: 'primary',
  disabled: false,
  type: 'button',
})
</script>

<template>
  <button :type="type" :disabled="disabled" class="base-button" :class="`button-${variant}`">
    <slot />
  </button>
</template>
