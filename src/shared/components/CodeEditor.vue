<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import loader from '@monaco-editor/loader'

// 本地部署（build/monaco-assets.ts 从 node_modules 同源供应），
// 不再依赖 jsDelivr CDN——国内网络下 CDN 失败会让编辑器完全没有高亮。
loader.config({ paths: { vs: '/monaco/vs' } })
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
let monacoApi: Awaited<ReturnType<typeof loader.init>> | null = null

onMounted(async () => {
  if (!container.value) return
  const monaco = await loader.init()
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
