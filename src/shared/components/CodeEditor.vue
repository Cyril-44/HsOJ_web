<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { loadMonaco } from '../monaco/loadMonaco'
import { useTheme } from '../theme/useTheme'

const props = withDefaults(
  defineProps<{ modelValue: string; language?: string }>(),
  { language: 'go' },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const container = ref<HTMLElement | null>(null)
const { isDark } = useTheme()
let editor: {
  dispose: () => void
  getValue: () => string
  setValue: (value: string) => void
  getModel?: () => unknown
} | null = null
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
onBeforeUnmount(() => editor?.dispose())
</script>
<template>
  <div
    ref="container"
    class="code-editor"
    role="textbox"
    :aria-label="$t('problem.submitCode')"
  />
</template>
