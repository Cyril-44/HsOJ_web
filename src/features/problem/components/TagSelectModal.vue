<script setup lang="ts">
import { computed, ref } from 'vue'
import IconButton from '../../../shared/components/IconButton.vue'

/**
 * 标签选择弹窗（题目列表筛选）：候选来自当前题目列表聚合
 * （含使用次数），支持搜索过滤与多选；"应用"写回选择，
 * Esc/取消丢弃草稿。show() 打开。
 */
const props = defineProps<{
  candidates: Array<{ name: string; count: number }>
  selected: string[]
}>()
const emit = defineEmits<{ apply: [tags: string[]] }>()

const dialog = ref<HTMLDialogElement | null>(null)
const draft = ref<string[]>([])
const search = ref('')

function show() {
  draft.value = [...props.selected]
  search.value = ''
  dialog.value?.showModal()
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
  const text = search.value.trim().toLowerCase()
  const list = text
    ? props.candidates.filter((item) =>
        item.name.toLowerCase().includes(text),
      )
    : props.candidates
  return [...list].sort((a, b) => {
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
        v-if="filtered.length === 0"
        class="muted"
      >
        {{ $t('tagModal.empty') }}
      </p>
    </div>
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
.tag-modal-actions .muted {
  margin-right: auto;
  font-size: 0.84rem;
}
</style>
