<script setup lang="ts">
import JsonEditorVue from 'json-editor-vue'
import { Mode } from 'vanilla-jsoneditor'
import 'vanilla-jsoneditor/themes/jse-theme-dark.css'
import { useTheme } from '../theme/useTheme'

defineProps<{
  modelValue: string
  height?: string
}>()

defineEmits<{
  'update:modelValue': [value: string]
}>()

const { isDark } = useTheme()
const textMode = Mode.text
</script>

<template>
  <div
    class="json-editor-field"
    :class="{ 'jse-theme-dark': isDark }"
    :style="height ? { height } : undefined"
  >
    <JsonEditorVue
      :model-value="modelValue"
      :mode="textMode"
      :stringified="true"
      :debounce="150"
      :navigation-bar="false"
      @update:model-value="
        (value: string | undefined) => $emit('update:modelValue', value ?? '')
      "
    />
  </div>
</template>
