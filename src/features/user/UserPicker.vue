<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PaginationBar from '../../shared/components/PaginationBar.vue'
import { useDebouncedSearch } from '../../shared/composables/useDebouncedSearch'

/**
 * 通用用户搜索选择组件：防抖搜索（服务端 q 过滤）+ 分页 + 多选，
 * 选中集合以 chip 展示并回调宿主。数据源二选一：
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
void useI18n()

import { authApi } from '../auth/api'
import { siteAdminApi } from '../admin/api'

const query = ref('')
const items = ref<PickedUser[]>([])
const total = ref(0)
const page = ref(1)
const isLoading = ref(false)
const errorMessage = ref('')
let generation = 0

const pages = computed(() => Math.max(1, Math.ceil(total.value / props.pageSize)))
const selectedIds = computed(() => new Set(props.modelValue.map((user) => user.id)))

async function load() {
  const run = ++generation
  isLoading.value = true
  errorMessage.value = ''
  try {
    if (props.source === 'admin') {
      const result = await siteAdminApi.users({
        q: query.value.trim() || undefined,
        page: page.value,
        pageSize: props.pageSize,
      })
      if (run !== generation) return
      items.value = result.items.map((user) => ({
        id: user.id,
        displayName: user.displayName,
      }))
      total.value = result.total
    } else {
      const result = await authApi.listUsers({
        q: query.value.trim() || undefined,
      })
      if (run !== generation) return
      // 目录端点是 cursor 分页；选择器一次取一窗（分页在客户端切片）。
      const all = result.items.map((user) => ({
        id: user.id,
        displayName: user.displayName,
      }))
      total.value = all.length
      items.value = all.slice((page.value - 1) * props.pageSize, page.value * props.pageSize)
    }
  } catch (error) {
    if (run === generation) errorMessage.value = String(error)
  } finally {
    if (run === generation) isLoading.value = false
  }
}

useDebouncedSearch(query, 300, () => {
  page.value = 1
  void load()
})
watch(page, () => void load())
void load()

function toggle(user: PickedUser) {
  const next = selectedIds.value.has(user.id)
    ? props.modelValue.filter((item) => item.id !== user.id)
    : [...props.modelValue, user]
  emit('update:modelValue', next)
}

function remove(user: PickedUser) {
  emit(
    'update:modelValue',
    props.modelValue.filter((item) => item.id !== user.id),
  )
}
</script>

<template>
  <div class="user-picker">
    <input
      v-model="query"
      type="search"
      class="user-picker-search"
      :placeholder="placeholder || $t('userPicker.searchPlaceholder')"
      :aria-label="$t('userPicker.searchLabel')"
    >
    <p
      v-if="errorMessage"
      class="user-picker-error"
      role="alert"
    >
      {{ errorMessage }}
    </p>
    <p
      v-else-if="isLoading"
      class="muted"
    >
      {{ $t('common.loading') }}
    </p>
    <template v-else>
      <div class="user-picker-list">
        <label
          v-for="user in items"
          :key="user.id"
          class="user-picker-row"
          :class="{ 'user-picker-row--selected': selectedIds.has(user.id) }"
        >
          <input
            type="checkbox"
            :checked="selectedIds.has(user.id)"
            @change="toggle(user)"
          >
          <span class="user-picker-name">{{ user.displayName }}</span>
          <span class="mono muted user-picker-id">{{ user.id.slice(0, 8) }}</span>
        </label>
        <p
          v-if="items.length === 0"
          class="muted user-picker-empty"
        >
          {{ $t('userPicker.noResults') }}
        </p>
      </div>
      <PaginationBar
        v-model:page="page"
        :pages="pages"
        :total="total"
      />
    </template>
    <div
      v-if="modelValue.length > 0"
      class="user-picker-chips"
    >
      <span
        v-for="user in modelValue"
        :key="user.id"
        class="user-picker-chip"
      >
        {{ user.displayName }}
        <button
          type="button"
          class="user-picker-chip-x"
          :aria-label="$t('common.delete')"
          @click="remove(user)"
        >×</button>
      </span>
    </div>
  </div>
</template>

<style scoped>
.user-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.user-picker-search {
  width: 100%;
}
.user-picker-list {
  display: flex;
  flex-direction: column;
  max-height: 240px;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 8px;
}
.user-picker-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  font-size: 13px;
  cursor: pointer;
}
.user-picker-row:hover {
  background: var(--surface-muted, #8881);
}
.user-picker-row--selected {
  background: color-mix(in srgb, var(--primary, #2563eb) 18%, transparent);
}
.user-picker-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.user-picker-id {
  font-size: 11px;
}
.user-picker-empty {
  margin: 0;
  padding: 8px 10px;
}
.user-picker-error {
  color: #e5484d;
  margin: 0;
}
.user-picker-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.user-picker-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 4px 1px 8px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary, #2563eb) 14%, transparent);
  font-size: 12.5px;
}
.user-picker-chip-x {
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  padding: 0 4px;
}
</style>
