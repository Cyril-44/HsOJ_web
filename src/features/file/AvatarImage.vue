<script setup lang="ts">
import { useAvatarImage } from './useAvatarImage'

const props = withDefaults(
  defineProps<{ source?: string | null; label?: string }>(),
  { source: '', label: '' },
)
defineOptions({ inheritAttrs: false })
const { imageUrl, handleImageError } = useAvatarImage(() => props.source)
</script>

<template>
  <img
    v-if="imageUrl"
    v-bind="$attrs"
    :src="imageUrl"
    :alt="label"
    referrerpolicy="no-referrer"
    @error="handleImageError"
  >
  <slot v-else />
</template>
