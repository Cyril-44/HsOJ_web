<script setup lang="ts">
import { computed, h, shallowRef, watch } from 'vue'
import { NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import IconButton from '../../../shared/components/IconButton.vue'
import type { ContestBatch } from '../types'
import type { useBatchRuns } from '../useBatchRuns'

const props = defineProps<{
  runs: ReturnType<typeof useBatchRuns>
  selectedId: string
  current?: ContestBatch | null
}>()
const emit = defineEmits<{ select: [run: ContestBatch]; retry: [] }>()
const { t } = useI18n()
const page = computed(() => props.runs.page?.page ?? 1)
const pages = computed(() => {
  const result = props.runs.page
  return result ? Math.ceil(result.total / result.pageSize) : 0
})
const items = computed(() => props.runs.page?.items ?? [])

// The selected run stays visible when the menu is browsing another page.
const selected = shallowRef<ContestBatch>()
watch(
  [items, () => props.selectedId],
  ([list, id]) => {
    const match = list.find((item) => item.id === id)
    if (match || selected.value?.id !== id) selected.value = match
  },
  { immediate: true },
)

function option(item: ContestBatch) {
  const time = new Date(item.createdAt).toLocaleString()
  const title = item.name || '#' + item.id.slice(0, 8)
  const details = [item.ownerName, time].filter(Boolean).join(' · ')
  const status = t(`contest.batch.status.${item.status}`)
  const summary = [title, item.ownerName || time].join(' · ')
  return {
    value: item.id,
    summary,
    label: () =>
      h('span', { class: 'batch-option', title }, [
        h('strong', title),
        h('span', status),
        h('small', details),
      ]),
  }
}
const options = computed(() => items.value.map(option))
function fallback(value: string | number) {
  const item = props.current ?? selected.value
  return item?.id === value
    ? option(item)
    : { value, summary: '#' + String(value).slice(0, 8) }
}
function select(id: string) {
  const item = items.value.find((item) => item.id === id)
  if (item && item.id !== props.selectedId) emit('select', item)
}
</script>

<template>
  <div class="batch-picker">
    <button
      v-if="runs.error && pages <= 1"
      class="secondary"
      type="button"
      :title="runs.error"
      @click="emit('retry')"
    >
      {{ $t('common.retry') }}
    </button>
    <NSelect
      v-else
      :aria-label="$t('contest.batch.selectRun')"
      :value="selectedId || null"
      :options="options"
      :fallback-option="fallback"
      :render-tag="({ option }) => String(option.summary)"
      :loading="runs.loading"
      :disabled="!runs.page?.total"
      :placeholder="
        $t(runs.loading ? 'contest.batch.loading' : 'contest.batch.selectRun')
      "
      :theme-overrides="{
        peers: {
          InternalSelection: {
            borderFocus: '1px solid var(--primary)',
            borderHover: '1px solid var(--primary)',
            boxShadowFocus: 'none',
          },
          InternalSelectMenu: {
            color: 'var(--surface)',
            optionTextColorActive: 'var(--primary)',
            optionCheckColor: 'var(--primary)',
            optionColorActive: 'color-mix(in srgb, var(--primary) 12%, transparent)',
            optionColorActivePending: 'color-mix(in srgb, var(--primary) 16%, transparent)',
          },
        },
      }"
      :consistent-menu-width="false"
      :menu-props="{
        class: 'batch-picker-menu',
        style: { width: 'min(370px, 92vw)' },
      }"
      placement="bottom-end"
      @update:value="select"
    >
      <template #empty>
        {{ $t('contest.batch.noRuns') }}
      </template>
      <template
        v-if="pages > 1"
        #action
      >
        <nav
          class="batch-page"
          :aria-label="$t('pagination.label')"
          @mousedown.prevent
        >
          <IconButton
            icon="first"
            :disabled="runs.loading || page <= 1"
            @click="runs.load(1)"
          />
          <IconButton
            icon="previous"
            :disabled="runs.loading || page <= 1"
            @click="runs.load(page - 1)"
          />
          <span aria-live="polite">{{ page }} / {{ pages }}</span>
          <IconButton
            icon="next"
            :disabled="runs.loading || page >= pages"
            @click="runs.load(page + 1)"
          />
          <IconButton
            icon="last"
            :disabled="runs.loading || page >= pages"
            @click="runs.load(pages)"
          />
        </nav>
        <div
          v-if="runs.error"
          role="alert"
        >
          {{ runs.error }}
        </div>
      </template>
    </NSelect>
  </div>
</template>

<style scoped>
.batch-picker {
  min-width: 0;
  width: min(100%, 320px);
}
.batch-page {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--muted);
  font-size: 0.84rem;
  font-variant-numeric: tabular-nums;
}
.batch-page span {
  margin: 0 6px;
}
:global(.batch-picker-menu .n-base-select-option__content) {
  flex: 1;
}
:global(.batch-picker-menu .batch-option) {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  width: 100%;
  min-width: 0;
  gap: 1px 12px;
  padding: 6px 0;
}
:global(.batch-picker-menu .batch-option strong),
:global(.batch-picker-menu .batch-option small) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
:global(.batch-picker-menu .batch-option small) {
  grid-column: 1 / -1;
  color: var(--muted);
}
:global(.batch-picker-menu .batch-option span) {
  font-size: 0.78rem;
}
</style>
