<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import { normalizeTagInput, TAG_MAX_COUNT, TAG_MAX_LENGTH } from '../problem-meta'

/**
 * 标签选择器：chips + 输入框 + 服务端标签字典自动补全。
 * 输入时按子串查询已有标签引导复用；无匹配时回车（或点下拉项）即新建——
 * 新建通过在题目上引用未知标签名由后端隐式完成，无独立建标签端点。
 * /tags 端点未上线（404）时自动退化为「仅新建」模式，不阻塞编辑。
 */
const props = withDefaults(
  defineProps<{
    modelValue: string[]
    placeholder?: string
  }>(),
  { placeholder: '' },
)
const emit = defineEmits<{ 'update:modelValue': [value: string[]] }>()

const { t } = useI18n()

const rootRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const draft = ref('')
const suggestions = ref<string[]>([])
const searching = ref(false)
const open = ref(false)
const activeIndex = ref(0)
const notice = ref('')

function includesTag(name: string): boolean {
  const lowered = name.toLowerCase()
  return props.modelValue.some((tag) => tag.toLowerCase() === lowered)
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
function scheduleSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => void runSearch(), 200)
}

async function runSearch() {
  if (!open.value) return
  const query = draft.value.trim()
  searching.value = true
  try {
    const result = await problemApi.tags(query ? { q: query, limit: 8 } : { limit: 8 })
    // 丢弃过期响应（输入已继续变化），并隐藏已选中的标签。
    if (query === draft.value.trim())
      suggestions.value = result.items
        .map((item) => item.name)
        .filter((name) => !includesTag(name))
  } catch {
    // 字典端点未上线或网络失败：建议为空，仅剩「新建」选项。
    if (query === draft.value.trim()) suggestions.value = []
  } finally {
    searching.value = false
  }
}

const normalDraft = computed(() => normalizeTagInput(draft.value))
const createOption = computed(() => {
  const name = normalDraft.value
  if (!name || includesTag(name) || suggestions.value.includes(name)) return null
  return name
})
const options = computed(() => {
  const list = suggestions.value.map((name) => ({ name, create: false }))
  if (createOption.value)
    list.push({ name: createOption.value, create: true })
  return list
})

function clampActive() {
  if (activeIndex.value >= options.value.length) activeIndex.value = 0
}

function choose(option: { name: string; create: boolean }) {
  if (props.modelValue.length >= TAG_MAX_COUNT) {
    notice.value = t('tag.limit', { n: TAG_MAX_COUNT })
    return
  }
  emit('update:modelValue', [...props.modelValue, option.name])
  draft.value = ''
  suggestions.value = []
  notice.value = ''
  clampActive()
  inputRef.value?.focus()
}

function remove(tag: string) {
  emit('update:modelValue', props.modelValue.filter((item) => item !== tag))
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!options.value.length) return
    event.preventDefault()
    const delta = event.key === 'ArrowDown' ? 1 : -1
    activeIndex.value =
      (activeIndex.value + delta + options.value.length) % options.value.length
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const option = options.value[activeIndex.value]
    if (option) choose(option)
    else if (normalDraft.value) choose({ name: normalDraft.value, create: true })
  } else if (
    event.key === 'Backspace' &&
    !draft.value &&
    props.modelValue.length
  ) {
    event.preventDefault()
    emit('update:modelValue', props.modelValue.slice(0, -1))
  } else if (event.key === 'Escape') {
    open.value = false
  }
}

function onInputFocus() {
  open.value = true
  void runSearch()
}

function onRootFocusout(event: FocusEvent) {
  if (!rootRef.value?.contains(event.relatedTarget as Node | null))
    open.value = false
}

onBeforeUnmount(() => clearTimeout(searchTimer))
</script>

<template>
  <div
    ref="rootRef"
    class="tag-input"
    @focusout="onRootFocusout"
  >
    <div class="tag-box">
      <span
        v-for="tag in modelValue"
        :key="tag"
        class="tag-chip"
      >
        {{ tag }}
        <button
          type="button"
          class="tag-chip-remove"
          :aria-label="t('tag.remove', { name: tag })"
          @click="remove(tag)"
        >×</button>
      </span>
      <input
        ref="inputRef"
        v-model="draft"
        type="text"
        class="tag-field"
        :placeholder="placeholder || t('tag.placeholder')"
        :maxlength="TAG_MAX_LENGTH"
        role="combobox"
        aria-controls="tag-suggestions"
        :aria-expanded="open"
        aria-autocomplete="list"
        @focus="onInputFocus"
        @input="scheduleSearch"
        @keydown="onKeydown"
      >
    </div>
    <p
      v-if="notice"
      class="tag-notice"
    >
      {{ notice }}
    </p>
    <ul
      v-if="open && (options.length || searching || draft.trim())"
      id="tag-suggestions"
      class="tag-menu"
      role="listbox"
    >
      <li
        v-for="(option, index) in options"
        :key="option.create ? `create:${option.name}` : option.name"
        :class="{ active: index === activeIndex }"
        role="option"
        :aria-selected="index === activeIndex"
        @mousedown.prevent
        @click="choose(option)"
      >
        <template v-if="option.create">
          <span class="tag-create-mark">＋</span>
          {{ t('tag.create', { name: option.name }) }}
        </template>
        <template v-else>
          {{ option.name }}
        </template>
      </li>
      <li
        v-if="searching && !options.length"
        class="tag-menu-status"
      >
        {{ t('common.loading') }}
      </li>
      <li
        v-else-if="!options.length"
        class="tag-menu-status"
      >
        {{ t('tag.noMatch') }}
      </li>
    </ul>
  </div>
</template>

<style scoped>
.tag-input {
  position: relative;
}
.tag-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-height: 42px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
.tag-box:focus-within {
  border-color: var(--primary);
  outline: 1px solid var(--primary);
  outline-offset: -1px;
}
.tag-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px 2px 10px;
  border-radius: 999px;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 0.8rem;
  font-weight: 650;
  white-space: nowrap;
}
.tag-chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.tag-chip-remove:hover {
  background: color-mix(in srgb, currentColor 18%, transparent);
}
.tag-field {
  flex: 1 1 120px;
  min-width: 80px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
}
.tag-field:focus {
  outline: none;
}
.tag-notice {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 0.78rem;
}
.tag-menu {
  position: absolute;
  z-index: 30;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  max-height: 240px;
  overflow-y: auto;
  margin: 0;
  padding: 4px;
  list-style: none;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised, var(--surface));
  box-shadow: 0 10px 28px rgb(15 23 42 / 14%);
}
.tag-menu li {
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 0.86rem;
  cursor: pointer;
}
.tag-menu li.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.tag-menu-status {
  color: var(--muted);
  cursor: default;
}
.tag-create-mark {
  margin-right: 2px;
  font-weight: 700;
}
</style>
