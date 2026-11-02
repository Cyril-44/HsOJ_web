<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { NSelect } from 'naive-ui'
import { authApi } from '../auth/api'
import { getApiErrorMessage } from '../../shared/api/http'
import { useNotificationMessage } from '../../shared/notifications/notifications'
const props = defineProps<{
  modelValue: string
  disabled?: boolean
  selectedLabel?: string
  excludeIds?: string[]
}>()
const emit = defineEmits<{ 'update:modelValue': [string] }>()
const options = ref<{ label: string; value: string }[]>([])
const loading = ref(false)
const shownOptions = computed(() =>
  props.modelValue &&
  !props.excludeIds?.includes(props.modelValue) &&
  !options.value.some((item) => item.value === props.modelValue)
    ? [
        {
          value: props.modelValue,
          label: props.selectedLabel || props.modelValue.slice(0, 8),
        },
        ...options.value,
      ]
    : options.value,
)
let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined
const error = useNotificationMessage('error')
onBeforeUnmount(() => {
  generation++
  clearTimeout(timer)
})
function search(q: string) {
  const version = ++generation
  clearTimeout(timer)
  timer = setTimeout(() => void load(q, version), 250)
}
async function load(q: string, version: number) {
  error.value = ''
  loading.value = true
  try {
    const page = await authApi.listUsers({
      q: q.trim() || undefined,
      page: 1,
      pageSize: 20,
    })
    if (version === generation)
      options.value = page.items
        .filter(
          (user) =>
            user.isActive !== false && !props.excludeIds?.includes(user.id),
        )
        .map((user) => ({ value: user.id, label: user.displayName }))
  } catch (cause) {
    if (version === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (version === generation) loading.value = false
  }
}
</script>
<template>
  <NSelect
    :value="props.modelValue || null"
    :disabled="disabled"
    :options="shownOptions"
    :loading="loading"
    :placeholder="$t('social.chooseUser')"
    :aria-label="$t('social.chooseUser')"
    filterable
    remote
    clearable
    @search="search"
    @focus="search('')"
    @update:value="emit('update:modelValue', $event ?? '')"
  />
</template>
