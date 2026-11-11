<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import IconButton from '../../../shared/components/IconButton.vue'
import { problemApi } from '../api'
import { getApiErrorMessage } from '../../../shared/api/http'

/**
 * 标签选择弹窗（题目列表筛选）：候选通过服务端字典搜索和分页，
 * 支持多选；"应用"写回选择，
 * Esc/取消丢弃草稿。show() 打开。
 */
const PAGE_SIZE = 50
const props = defineProps<{ selected: string[] }>()
const emit = defineEmits<{ apply: [tags: string[]] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const draft = ref<string[]>([])
const search = ref('')
const candidates = ref<Array<{ name: string; count: number }>>([])
const page = ref(1)
const hasMore = ref(false)
const loading = ref(false)
const loadError = ref('')
let generation = 0
let pendingRequest: { generation: number; query: string; page: number } | null = null
let searchTimer: ReturnType<typeof setTimeout> | undefined
let suppressSearch = false
let activeQuery = ''

function show() {
  generation++
  draft.value = [...props.selected]
  suppressSearch = true
  search.value = ''
  activeQuery = ''
  suppressSearch = false
  clearTimeout(searchTimer)
  candidates.value = []
  page.value = 1
  hasMore.value = false
  loadError.value = ''
  dialog.value?.showModal()
  requestPage(generation, '', 1)
}

function requestPage(requestGeneration: number, query: string, pageNumber: number) {
  if (requestGeneration !== generation || !dialog.value?.open) return
  const request = { generation: requestGeneration, query, page: pageNumber }
  if (loading.value) {
    pendingRequest = request
    return
  }
  loading.value = true
  loadError.value = ''
  void problemApi.tags({ ...(query ? { q: query } : {}), page: pageNumber, limit: PAGE_SIZE })
    .then((result) => {
      if (request.generation !== generation || !dialog.value?.open) return
      const mapped = result.items.map((tag) => ({ name: tag.name, count: tag.usageCount }))
      if (request.page === 1) candidates.value = mapped
      else {
        const known = new Set(candidates.value.map((item) => item.name))
        candidates.value = [...candidates.value, ...mapped.filter((item) => !known.has(item.name))]
      }
      page.value = request.page
      hasMore.value = result.hasMore
    })
    .catch((error: unknown) => {
      if (request.generation === generation && dialog.value?.open)
        loadError.value = getApiErrorMessage(error)
    })
    .finally(() => {
      loading.value = false
      const next = pendingRequest
      pendingRequest = null
      if (next) requestPage(next.generation, next.query, next.page)
    })
}

function onClose() {
  generation++
  pendingRequest = null
  clearTimeout(searchTimer)
}

watch(search, (value) => {
  if (suppressSearch) return
  const query = value.trim()
  if (query === activeQuery) return
  activeQuery = query
  generation++
  const requestGeneration = generation
  candidates.value = []
  page.value = 1
  hasMore.value = false
  loadError.value = ''
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    if (!dialog.value?.open) return
    requestPage(requestGeneration, query, 1)
  }, 250)
}, { flush: 'sync' })

function loadMore() {
  if (loadError.value) {
    requestPage(generation, search.value.trim(), candidates.value.length ? page.value + 1 : 1)
    return
  }
  if (loading.value || !hasMore.value) return
  requestPage(generation, search.value.trim(), page.value + 1)
}

function toggle(name: string) {
  draft.value = draft.value.includes(name)
    ? draft.value.filter((item) => item !== name)
    : [...draft.value, name]
}

function apply() {
  dialog.value?.close()
  emit('apply', [...draft.value])
}

const filtered = computed(() => {
  return [...candidates.value].sort((a, b) => {
    const inDraft = Number(draft.value.includes(b.name)) - Number(draft.value.includes(a.name))
    return inDraft !== 0 ? inDraft : b.count - a.count || a.name.localeCompare(b.name)
  })
})

defineExpose({ show })
</script>

<template>
  <dialog
    ref="dialog"
    class="tag-modal"
    @cancel.prevent
    @close="onClose"
  >
    <header class="tag-modal-header">
      <h2>{{ $t('tagModal.title') }}</h2>
      <IconButton
        class="tag-modal-close"
        :label="$t('common.close')"
        @click="dialog?.close()"
      />
    </header>
    <input
      v-model="search"
      autofocus
      type="search"
      class="tag-modal-search"
      :placeholder="$t('tagModal.search')"
    >
    <div class="tag-modal-list">
      <button
        v-for="item in filtered"
        :key="item.name"
        type="button"
        class="tag-modal-chip"
        :class="{ active: draft.includes(item.name) }"
        @click="toggle(item.name)"
      >
        {{ item.name }}
        <span class="tag-modal-count">{{ item.count }}</span>
      </button>
      <p
        v-if="loadError"
        class="muted"
      >
        {{ loadError }}
      </p>
      <p
        v-else-if="loading && filtered.length === 0"
        class="muted"
        aria-live="polite"
      >
        {{ $t('common.loading') }}
      </p>
      <p
        v-else-if="filtered.length === 0"
        class="muted"
      >
        {{ $t('tagModal.empty') }}
      </p>
    </div>
    <button
      v-if="hasMore || loadError"
      type="button"
      class="secondary tag-modal-more"
      :disabled="loading"
      @click="loadMore"
    >
      {{ loading ? $t('common.loading') : $t('common.loadMore') }}
    </button>
    <div class="tag-modal-actions">
      <span class="muted">{{ $t('tagModal.selectedCount', { n: draft.length }) }}</span>
      <button
        type="button"
        class="secondary"
        @click="draft = []"
      >
        {{ $t('tagModal.clear') }}
      </button>
      <button
        type="button"
        class="primary"
        @click="apply"
      >
        {{ $t('tagModal.apply') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.tag-modal {
  width: min(560px, calc(100vw - 48px));
  padding: 20px 22px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: inherit;
  box-shadow: 0 18px 44px #00000033;
}
.tag-modal::backdrop {
  background: rgb(0 0 0 / 45%);
}
.tag-modal h2 {
  margin: 0;
  font-size: 1.05rem;
}
.tag-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
:deep(.tag-modal-close) {
  margin: -4px -6px -4px 8px;
}
.tag-modal-search {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 12px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-raised, var(--surface));
  color: inherit;
  font: inherit;
}
.tag-modal-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-height: 300px;
  overflow-y: auto;
  padding: 2px;
}
.tag-modal-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: inherit;
  font: inherit;
  font-size: 0.84rem;
  cursor: pointer;
}
.tag-modal-chip:hover {
  border-color: var(--primary);
  color: var(--primary);
}
.tag-modal-chip.active {
  border-color: var(--primary);
  background: var(--primary-soft);
  color: var(--primary);
  font-weight: 650;
}
.tag-modal-count {
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, currentColor 12%, transparent);
  font-size: 0.72rem;
}
.tag-modal-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 14px;
}
.tag-modal-more {
  margin-top: 10px;
}
.tag-modal-actions .muted {
  margin-right: auto;
  font-size: 0.84rem;
}
</style>
