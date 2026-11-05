<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import type {
  ProblemEditorSnapshot,
  ProblemHistoryDetail,
  ProblemRevision,
} from '../types'
import StatementRenderer from './StatementRenderer.vue'
import TestdataScoreSummary from './TestdataScoreSummary.vue'
import HistoryRestoreAction from './HistoryRestoreAction.vue'
import IconButton from '../../../shared/components/IconButton.vue'
import { getApiErrorMessage } from '../../../shared/api/http'

const props = defineProps<{
  open: boolean
  problem: ProblemEditorSnapshot | null
  slug: string
  restoringId?: string
}>()
const emit = defineEmits<{
  close: []
  restore: [revision: ProblemRevision, reason: string]
}>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const items = ref<ProblemRevision[]>([])
const detail = ref<ProblemHistoryDetail>()
const selectedId = ref('')
const page = ref(1),
  total = ref(0)
const loading = ref(false),
  error = ref('')
const tab = ref<'statement' | 'config' | 'testdata'>('statement')
const branch = ref('')
let generation = 0,
  inspection = 0
const selectedContent = computed(
  () =>
    detail.value?.revision.branches.find(
      (item) => item.branch === branch.value,
    ) ?? detail.value?.revision.branches[0],
)
const scores = computed(() =>
  (detail.value?.testdata?.groups ?? []).map((group) => ({
    name: group.name,
    score: group.score ?? 0,
    scoringType: group.scoringType ?? 'sum',
    caseCount: group.cases?.length ?? 0,
    dependencyGroupNames: group.dependencyGroupNames,
  })),
)
async function inspect(id: string) {
  const request = ++inspection
  selectedId.value = id
  try {
    const value = await problemApi.historyDetail(props.slug, id)
    if (request !== inspection || !props.open) return
    detail.value = value
    branch.value = value.revision.branches[0]?.branch ?? ''
  } catch (cause) {
    if (request === inspection) error.value = getApiErrorMessage(cause)
  }
}
async function load() {
  const request = ++generation
  loading.value = true
  error.value = ''
  try {
    const result = await problemApi.history(props.slug, {
      page: page.value,
      pageSize: 20,
    })
    if (request !== generation || !props.open) return
    items.value = result.items
    total.value = result.total
    if (result.items.length)
      await inspect(
        result.items.some((item) => item.id === selectedId.value)
          ? selectedId.value
          : result.items[0].id,
      )
    else detail.value = undefined
  } catch (cause) {
    if (request === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (request === generation) loading.value = false
  }
}
watch(
  [() => props.open, () => props.slug],
  async ([open]) => {
    if (open) {
      page.value = 1
      await nextTick()
      if (!dialog.value?.open) dialog.value?.showModal()
      void load()
    } else {
      generation++
      inspection++
      dialog.value?.close()
    }
  },
  { immediate: true },
)
watch(
  () => props.problem?.currentRevisionId,
  () => {
    if (props.open) void load()
  },
)
function turn(delta: number) {
  page.value += delta
  void load()
}
</script>

<template>
  <dialog
    ref="dialog"
    :aria-label="t('problemEditor.historyToggle')"
    class="revision-drawer"
    @cancel.prevent="emit('close')"
    @click="
      (event) => {
        if (event.target === dialog) emit('close')
      }
    "
  >
    <header class="history-header">
      <h2>{{ t('problemEditor.historyToggle') }}</h2>
      <div class="history-actions">
        <HistoryRestoreAction
          v-if="detail"
          :key="`${slug}:${detail.revision.id}`"
          :revision="detail.revision.revisionNo"
          :disabled="
            loading || detail.revision.id !== selectedId || Boolean(restoringId)
          "
          :auto-reason="`恢复题目修订 #${detail.revision.revisionNo}`"
          @run="emit('restore', detail!.revision, $event)"
        /><IconButton @click="emit('close')" />
      </div>
    </header>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
      <button
        type="button"
        @click="load"
      >
        {{ t('common.retry') }}
      </button>
    </p>
    <p
      v-if="loading"
      role="status"
    >
      {{ t('common.loading') }}
    </p>
    <div class="history-columns">
      <nav
        aria-label="修订列表"
        class="history-list"
      >
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          :class="{ active: item.id === selectedId }"
          @click="inspect(item.id)"
        >
          <strong>#{{ item.revisionNo }} · {{ item.action }}</strong><span>{{ item.reason }}</span><small>{{ new Date(item.createdAt).toLocaleString() }}</small>
        </button>
        <div class="history-pages">
          <IconButton
            icon="previous"
            :disabled="page <= 1 || loading"
            @click="turn(-1)"
          /><span>{{ page }} / {{ Math.max(1, Math.ceil(total / 20)) }}</span><IconButton
            icon="next"
            :disabled="page * 20 >= total || loading"
            @click="turn(1)"
          />
        </div>
      </nav>
      <section
        v-if="detail"
        class="history-preview"
      >
        <div
          class="history-tabs"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="tab === 'statement'"
            @click="tab = 'statement'"
          >
            {{ t('problem.statement') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="tab === 'config'"
            @click="tab = 'config'"
          >
            {{ t('problemEditor.editorTabs.config') }}
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="tab === 'testdata'"
            @click="tab = 'testdata'"
          >
            {{ t('problemEditor.editorTabs.testdata') }}
          </button>
        </div>
        <div class="history-preview-body">
          <template v-if="tab === 'statement'">
            <select
              v-if="detail.revision.branches.length > 1"
              v-model="branch"
            >
              <option
                v-for="item in detail.revision.branches"
                :key="item.branch"
                :value="item.branch"
              >
                {{ item.branch }} · {{ item.title }}
              </option>
            </select>
            <StatementRenderer
              v-if="selectedContent"
              :content="selectedContent"
            />
          </template>
          <dl v-else-if="tab === 'config'">
            <dt>{{ t('problemEditor.fields.type') }}</dt>
            <dd>{{ detail.revision.typeCode }}</dd>
            <dt>{{ t('problemEditor.fields.timeLimit') }}</dt>
            <dd>{{ detail.revision.timeLimitMs }} ms</dd>
            <dt>{{ t('problemEditor.fields.memoryLimit') }}</dt>
            <dd>{{ detail.revision.memoryLimitKb }} KiB</dd>
            <dt>{{ t('problemEditor.fields.tags') }}</dt>
            <dd>{{ detail.tags.join(' · ') }}</dd>
            <dt>{{ t('problemEditor.fields.languages') }}</dt>
            <dd>
              {{
                detail.languages
                  .map((item) => `${item.language} ${item.version}`)
                  .join(' · ')
              }}
            </dd>
          </dl>
          <TestdataScoreSummary
            v-else
            :groups="scores"
          />
        </div>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.revision-drawer {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(1100px, 96vw);
  height: 100dvh;
  max-height: 100dvh;
  max-width: 100vw;
  margin: 0;
  padding: 20px;
  border: 0;
  background: var(--surface);
  color: var(--text);
  box-shadow: -8px 0 30px #0004;
  overflow: hidden;
}
.revision-drawer[open] {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.revision-drawer::backdrop {
  background: #0009;
}
.history-header,
.history-pages,
.history-tabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.history-columns {
  display: grid;
  grid-template-columns: minmax(200px, 27%) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  flex: 1;
  min-height: 0;
  gap: 20px;
}
.history-header,
.revision-drawer > p {
  flex-shrink: 0;
}
.history-list,
.history-preview-body {
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
.history-preview {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.history-preview-body {
  flex: 1;
  padding-top: 14px;
}
.history-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.history-header h2 {
  margin: 0;
  font-size: 1.1rem;
}
.history-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.history-list > button {
  display: grid;
  flex-shrink: 0;
  overflow-wrap: anywhere;
  text-align: left;
  gap: 4px;
  padding: 10px;
  border: 0;
  background: transparent;
}
.history-list > button.active {
  background: var(--primary-soft);
  color: var(--primary);
}
.history-list > button {
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.history-list > button:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
.history-list > button:not(.active):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.history-list small {
  opacity: 0.65;
}
.history-pages {
  position: sticky;
  bottom: 0;
  flex-shrink: 0;
  margin-top: auto;
  padding: 8px 0;
  background: var(--surface);
}
.history-tabs {
  flex: none;
  justify-content: start;
  border-bottom: 1px solid var(--border);
}
.history-tabs button {
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 10px 14px;
  color: var(--muted);
  border-bottom: 3px solid transparent;
}
.history-tabs button[aria-selected='true'] {
  color: var(--primary);
  border-bottom-color: var(--primary);
}
@media (max-width: 700px) {
  .history-columns {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(0, 30%) minmax(0, 1fr);
  }
}
</style>
