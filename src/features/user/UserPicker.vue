<script setup lang="ts">
import { computed, ref } from 'vue'
import { NSelect, type SelectOption } from 'naive-ui'
import { useDebouncedSearch } from '../../shared/composables/useDebouncedSearch'
import { authApi } from '../auth/api'
import { siteAdminApi } from '../admin/api'

/**
 * 通用用户搜索选择组件：防抖服务端搜索 + 多选。数据源二选一：
 * - users（默认）：/users 公共目录（q 按昵称过滤）；
 * - admin：/admin/users（平台管理员，含邮箱过滤）。
 */
export type PickedUser = { id: string; displayName: string }

const props = withDefaults(
  defineProps<{
    /** admin = /admin/users（需要平台管理员）；缺省公共目录。 */
    source?: 'users' | 'admin'
    /** 已选用户（宿主持有；组件展示 chip 并在勾选变化时 emit）。 */
    modelValue?: PickedUser[]
    placeholder?: string
    pageSize?: number
  }>(),
  { source: 'users', modelValue: () => [], placeholder: '', pageSize: 20 },
)
const emit = defineEmits<{ 'update:modelValue': [users: PickedUser[]] }>()

const query = ref('')
const items = ref<PickedUser[]>([])
const isLoading = ref(false)
const errorMessage = ref('')
const hasLoaded = ref(false)
let generation = 0

const options = computed<SelectOption[]>(() => {
  const users = new Map(
    [...props.modelValue, ...items.value].map((user) => [user.id, user]),
  )
  return [...users.values()].map((user) => ({
    label: user.displayName,
    value: user.id,
  }))
})

async function load() {
  const run = ++generation
  isLoading.value = true
  errorMessage.value = ''
  try {
    if (props.source === 'admin') {
      const result = await siteAdminApi.users({
        q: query.value.trim() || undefined,
        page: 1,
        pageSize: props.pageSize,
      })
      if (run !== generation) return
      items.value = result.items.map((user) => ({
        id: user.id,
        displayName: user.displayName,
      }))
    } else {
      const result = await authApi.listUsers({
        q: query.value.trim() || undefined,
        page: 1,
        pageSize: props.pageSize,
      })
      if (run !== generation) return
      items.value = result.items.map((user) => ({
        id: user.id,
        displayName: user.displayName,
      }))
    }
    hasLoaded.value = true
  } catch (error) {
    if (run === generation) errorMessage.value = String(error)
  } finally {
    if (run === generation) isLoading.value = false
  }
}

useDebouncedSearch(query, 300, () => {
  void load()
})

function handleFocus() {
  if (!hasLoaded.value && !isLoading.value) void load()
}

function updateSelection(
  value: string | number | Array<string | number> | null,
) {
  const ids = (Array.isArray(value) ? value : value == null ? [] : [value]).map(
    String,
  )
  const users = new Map(
    [...props.modelValue, ...items.value].map((user) => [user.id, user]),
  )
  emit(
    'update:modelValue',
    ids.map((id) => users.get(id) ?? { id, displayName: id.slice(0, 8) }),
  )
}
</script>

<template>
  <div class="user-picker">
    <NSelect
      class="user-picker-select"
      :value="modelValue.map((user) => user.id)"
      :options="options"
      :loading="isLoading"
      :status="errorMessage ? 'error' : undefined"
      :placeholder="placeholder || $t('userPicker.searchPlaceholder')"
      :aria-label="$t('userPicker.searchLabel')"
      multiple
      filterable
      remote
      clearable
      size="small"
      max-tag-count="responsive"
      @focus="handleFocus"
      @search="query = $event"
      @update:value="updateSelection"
    >
      <template #empty>
        {{ $t('userPicker.noResults') }}
      </template>
    </NSelect>
    <p
      v-if="errorMessage"
      class="user-picker-error"
      role="alert"
    >
      {{ errorMessage }}
    </p>
  </div>
</template>

<style scoped>
.user-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.user-picker-select {
  width: 100%;
}
.user-picker-error {
  color: #e5484d;
  margin: 0;
}
</style>
