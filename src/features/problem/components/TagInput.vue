<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import {
  normalizeTagInput,
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
} from '../problem-meta'

/**
 * 回车采用输入的标签；方向键或点击可选用已有标签。
 * 新标签在保存题目时由后端创建，字典查询失败不阻塞输入。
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
const menuId = `${useId()}-tag-suggestions`
const draft = ref('')
const suggestions = ref<string[]>([])
const searching = ref(false)
const open = ref(false)
const activeIndex = ref(-1)
const notice = ref('')
const normalDraft = computed(() => normalizeTagInput(draft.value))

function includesTag(name: string): boolean {
  const lowered = name.toLowerCase()
  return props.modelValue.some((tag) => tag.toLowerCase() === lowered)
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
let searchVersion = 0

function cancelSearch() {
  clearTimeout(searchTimer)
  searchVersion++
  searching.value = false
}

function scheduleSearch() {
  cancelSearch()
  suggestions.value = []
  activeIndex.value = -1
  notice.value = ''
  if (inputRef.value?.matches(':focus')) open.value = true
  if (open.value) searchTimer = setTimeout(() => void runSearch(), 200)
}

async function runSearch() {
  if (!open.value) return
  const version = ++searchVersion
  const query = normalDraft.value
  searching.value = true
  try {
    const result = await problemApi.tags(
      query ? { q: query, limit: 8 } : { limit: 8 },
    )
    if (version === searchVersion)
      suggestions.value = result.items.map((item) => item.name)
  } catch {
    if (version === searchVersion) suggestions.value = []
  } finally {
    if (version === searchVersion) searching.value = false
  }
}

watch(draft, scheduleSearch, { flush: 'sync' })

const options = computed(() => {
  const names = suggestions.value.filter((name) => !includesTag(name))
  const name = normalDraft.value
  if (!name || includesTag(name))
    return names.map((name) => ({ name, create: false }))
  const exact = names.find((item) => item.toLowerCase() === name.toLowerCase())
  return [
    { name: exact || name, create: !exact },
    ...names
      .filter((item) => item !== exact)
      .map((name) => ({ name, create: false })),
  ]
})
const highlightedIndex = computed(() => {
  if (activeIndex.value >= 0 && activeIndex.value < options.value.length)
    return activeIndex.value
  return normalDraft.value && !includesTag(normalDraft.value) ? 0 : -1
})
const menuOpen = computed(
  () =>
    open.value &&
    (options.value.length > 0 || searching.value || !!normalDraft.value),
)

function choose(option: { name: string; create: boolean }) {
  if (!option.name || includesTag(option.name)) return
  if (props.modelValue.length >= TAG_MAX_COUNT) {
    notice.value = t('tag.limit', { n: TAG_MAX_COUNT })
    return
  }
  emit('update:modelValue', [...props.modelValue, option.name])
  cancelSearch()
  suggestions.value = []
  activeIndex.value = -1
  notice.value = ''
  draft.value = ''
  inputRef.value?.focus()
}

function remove(tag: string) {
  notice.value = ''
  emit(
    'update:modelValue',
    props.modelValue.filter((item) => item !== tag),
  )
}

function onKeydown(event: KeyboardEvent) {
  // Enter during IME composition confirms text, not a tag.
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (!options.value.length) return
    event.preventDefault()
    open.value = true
    const delta = event.key === 'ArrowDown' ? 1 : -1
    const current = highlightedIndex.value
    activeIndex.value =
      current < 0
        ? delta > 0
          ? 0
          : options.value.length - 1
        : (current + delta + options.value.length) % options.value.length
    void nextTick(() => {
      rootRef.value
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest' })
    })
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const option = options.value[highlightedIndex.value]
    if (option) choose(option)
  } else if (
    event.key === 'Backspace' &&
    !draft.value &&
    props.modelValue.length
  ) {
    event.preventDefault()
    emit('update:modelValue', props.modelValue.slice(0, -1))
  } else if (event.key === 'Escape') {
    open.value = false
    activeIndex.value = -1
    cancelSearch()
  }
}

function onInputFocus() {
  open.value = true
  activeIndex.value = -1
  cancelSearch()
  void runSearch()
}

function onRootFocusout(event: FocusEvent) {
  if (!rootRef.value?.contains(event.relatedTarget as Node | null)) {
    open.value = false
    cancelSearch()
  }
}

onBeforeUnmount(cancelSearch)
</script>

<template>
  <div ref="rootRef" class="tag-input" @focusout="onRootFocusout">
    <div class="tag-box">
      <span v-for="tag in modelValue" :key="tag" class="tag-chip">
        {{ tag }}
        <button
          type="button"
          class="tag-chip-remove"
          :aria-label="t('tag.remove', { name: tag })"
          @click="remove(tag)"
        >
          ×
        </button>
      </span>
      <input
        ref="inputRef"
        v-model="draft"
        type="text"
        class="tag-field"
        :aria-label="placeholder || t('tag.placeholder')"
        :placeholder="placeholder || t('tag.placeholder')"
        :maxlength="TAG_MAX_LENGTH"
        role="combobox"
        :aria-controls="menuOpen ? menuId : undefined"
        :aria-activedescendant="
          menuOpen && highlightedIndex >= 0
            ? `${menuId}-${highlightedIndex}`
            : undefined
        "
        :aria-expanded="menuOpen"
        aria-autocomplete="list"
        autocomplete="off"
        @focus="onInputFocus"
        @keydown="onKeydown"
      />
    </div>
    <p v-if="notice" class="tag-notice">
      {{ notice }}
    </p>
    <ul v-if="menuOpen" :id="menuId" class="tag-menu" role="listbox">
      <li
        v-for="(option, index) in options"
        :id="`${menuId}-${index}`"
        :key="option.create ? `create:${option.name}` : option.name"
        :class="{
          active: index === highlightedIndex,
          'tag-option-create': option.create,
        }"
        role="option"
        :aria-selected="index === highlightedIndex"
        @mousedown.prevent
        @click="choose(option)"
      >
        <span v-if="option.create" class="tag-create-mark" aria-hidden="true"
          >＋</span
        >
        <span class="tag-option-name">{{
          option.create ? t('tag.create', { name: option.name }) : option.name
        }}</span>
        <kbd
          v-if="index === highlightedIndex"
          class="tag-option-key"
          aria-hidden="true"
          >Enter ↵</kbd
        >
      </li>
      <li v-if="searching && !options.length" class="tag-menu-status">
        {{ t('common.loading') }}
      </li>
      <li
        v-else-if="!options.length && normalDraft && includesTag(normalDraft)"
        class="tag-menu-status"
      >
        {{ t('tag.alreadySelected') }}
      </li>
      <li v-else-if="!options.length" class="tag-menu-status">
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
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 0.86rem;
  cursor: pointer;
}
.tag-menu li.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.tag-menu [role='option']:hover {
  background: var(--primary-soft);
}
.tag-option-create {
  color: var(--primary);
  font-weight: 650;
}
.tag-option-name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.tag-option-key {
  flex: none;
  color: var(--muted);
  font: inherit;
  font-size: 0.72rem;
}
.tag-menu-status {
  color: var(--muted);
  cursor: default;
}
.tag-create-mark {
  font-weight: 700;
}
</style>
