<script setup lang="ts">
import { onBeforeUnmount, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { NPopover } from 'naive-ui'
import { problemApi } from '../../problem/api'
import type { ProblemSummary } from '../../problem/types'

const value = defineModel<string>({ required: true })
const { t } = useI18n()
const listId = useId()
const results = ref<ProblemSummary[]>([])
const open = ref(false),
  loading = ref(false),
  failed = ref(false)
const active = ref(-1)
let generation = 0,
  timer: ReturnType<typeof setTimeout> | undefined
async function search() {
  const run = ++generation
  loading.value = true
  failed.value = false
  try {
    const page = await problemApi.list({
      scope: 'all',
      q: value.value.trim() || undefined,
      page: 1,
      pageSize: 10,
    })
    if (run === generation) {
      results.value = page.items
      active.value = -1
    }
  } catch {
    if (run === generation) {
      results.value = []
      failed.value = true
    }
  } finally {
    if (run === generation) loading.value = false
  }
}
watch(value, () => {
  generation++
  clearTimeout(timer)
  results.value = []
  if (open.value) timer = setTimeout(search, 250)
})
function focus() {
  open.value = true
  void search()
}
function select(item: ProblemSummary) {
  value.value = item.slug
  open.value = false
}
function keydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    open.value = false
    return
  }
  if (!open.value) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const count = results.value.length
    if (count)
      active.value =
        (active.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
  } else if (
    event.key === 'Enter' &&
    active.value >= 0 &&
    results.value[active.value]
  ) {
    event.preventDefault()
    select(results.value[active.value]!)
  }
}
function blur(event: FocusEvent) {
  if (
    !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)
  )
    open.value = false
}
onBeforeUnmount(() => {
  generation++
  clearTimeout(timer)
})
</script>

<template>
  <div
    class="contest-problem-search"
    @focusout="blur"
  >
    <NPopover
      :show="open"
      trigger="manual"
      placement="bottom-start"
      :show-arrow="false"
      width="trigger"
      raw
      @clickoutside="open = false"
    >
      <template #trigger>
        <input
          v-model="value"
          required
          role="combobox"
          aria-autocomplete="list"
          :aria-controls="listId"
          :aria-activedescendant="
            active >= 0 ? `${listId}-${active}` : undefined
          "
          :aria-expanded="open"
          :aria-label="t('contest.problemSearch')"
          :placeholder="t('contest.problemSearch')"
          autocomplete="off"
          @focus="focus"
          @keydown="keydown"
        >
      </template>
      <div
        v-if="open"
        :id="listId"
        class="problem-search-results"
        role="listbox"
        :aria-label="t('contest.problemSearch')"
        @mousedown.prevent
      >
        <p v-if="loading">
          {{ t('common.loading') }}
        </p>
        <button
          v-else-if="failed"
          type="button"
          class="search-retry"
          @click="search"
        >
          {{ t('common.retry') }}
        </button>
        <template v-else>
          <button
            v-for="(item, index) in results"
            :id="`${listId}-${index}`"
            :key="item.id"
            type="button"
            role="option"
            :aria-selected="active === index"
            @click="select(item)"
          >
            <strong>{{ item.slug }}</strong><span>{{
              item.currentRevision.branches?.[0]?.title || item.slug
            }}</span>
          </button>
          <p v-if="!results.length">
            {{ t('contest.noSearchResults') }}
          </p>
        </template>
      </div>
    </NPopover>
  </div>
</template>

<style scoped>
.contest-problem-search {
  position: relative;
  min-width: 0;
}
.contest-problem-search input {
  width: 100%;
  box-sizing: border-box;
}
.problem-search-results {
  width: 100%;
  max-height: 300px;
  overflow: auto;
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: 0 12px 30px #0004;
}
.problem-search-results button {
  width: 100%;
  display: flex;
  gap: 10px;
  text-align: left;
  padding: 9px 10px;
  border: 0;
  border-radius: 6px;
  color: var(--text);
  background: transparent;
}
.problem-search-results button:hover,
.problem-search-results button[aria-selected='true'] {
  background: color-mix(in srgb, var(--primary) 13%, transparent);
}
.problem-search-results span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
}
.problem-search-results p {
  padding: 8px;
  font-size: 13px;
  color: var(--muted);
  margin: 0;
}
</style>
