<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { loadMonaco } from '../monaco/loadMonaco'
import { useTheme } from '../theme/useTheme'
import type { editor as MonacoEditor } from 'monaco-editor'

const props = withDefaults(
  defineProps<{
    modelValue: string
    language?: string
    readOnly?: boolean
    label?: string
  }>(),
  { language: 'go', readOnly: false, label: '' },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const container = ref<HTMLElement | null>(null)
const { isDark } = useTheme()
let editor: MonacoEditor.IStandaloneCodeEditor | null = null
let monacoApi: Awaited<ReturnType<typeof loadMonaco>> | null = null

onMounted(async () => {
  if (!container.value) return
  const monaco = await loadMonaco()
  if (!container.value) return
  monacoApi = monaco
  const instance = monaco.editor.create(container.value, {
    value: props.modelValue,
    language: props.language,
    theme: isDark.value ? 'vs-dark' : 'vs',
    automaticLayout: true,
    minimap: { enabled: false },
    readOnly: props.readOnly,
    // Monaco 0.52's caret-word highlighter leaves a rejected debounce promise
    // when an editor closes during its 50 ms delay. Selection highlighting
    // remains available without this background caret lookup.
    occurrencesHighlight: 'off',
  })
  instance.onDidChangeModelContent(() =>
    emit('update:modelValue', instance.getValue()),
  )
  editor = instance
})
watch(
  () => props.modelValue,
  (value) => {
    if (editor && editor.getValue() !== value) editor.setValue(value)
  },
)
watch(
  () => props.language,
  (language) => {
    const model = editor?.getModel?.()
    if (monacoApi && model) {
      monacoApi.editor.setModelLanguage(
        model as Parameters<typeof monacoApi.editor.setModelLanguage>[0],
        language,
      )
    }
  },
)
watch(isDark, (dark) => monacoApi?.editor.setTheme(dark ? 'vs-dark' : 'vs'))
watch(
  () => props.readOnly,
  (value) => editor?.updateOptions({ readOnly: value }),
)
onBeforeUnmount(() => {
  const model = editor?.getModel()
  editor?.dispose()
  model?.dispose()
  editor = null
})
</script>
<template>
  <div
    ref="container"
    class="code-editor"
    role="textbox"
    :aria-readonly="readOnly"
    :aria-label="label || $t('problem.submitCode')"
  />
</template>
