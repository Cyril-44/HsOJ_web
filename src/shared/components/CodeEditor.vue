<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import loader from '@monaco-editor/loader'

const props = defineProps<{ modelValue: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const container = ref<HTMLElement | null>(null)
let editor: { dispose: () => void } | null = null

onMounted(async () => {
  if (!container.value) return
  const monaco = await loader.init()
  const instance = monaco.editor.create(container.value, { value: props.modelValue, language: 'go', automaticLayout: true, minimap: { enabled: false } })
  instance.onDidChangeModelContent(() => emit('update:modelValue', instance.getValue()))
  editor = instance
})
onBeforeUnmount(() => editor?.dispose())
</script>
<template><div ref="container" class="code-editor" role="textbox" :aria-label="$t('problem.submitCode')" /></template>
