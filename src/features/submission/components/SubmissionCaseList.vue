<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type {
  SubmissionCasePreview,
  SubmissionCaseResult,
  SubmissionSubtaskResult,
} from '../types'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { submissionApi } from '../api'
import { useI18n } from 'vue-i18n'
import SubmissionCaseDetail from './SubmissionCaseDetail.vue'

const props = defineProps<{
  filesAvailable?: boolean
  cases: SubmissionCaseResult[]
  subtaskResults?: SubmissionSubtaskResult[]
  /** Download names use the problem slug. */
  problemSlug: string
  /** Output files use the submission UUID as a filename prefix. */
  submissionId: string
  revisionId: string
  /** Historical results do not offer input/answer downloads. */
  testdataDownloads?: boolean
}>()

type CaseView = 'grid' | 'list'
const VIEW_STORAGE_KEY = 'oj.submission.case-view'

function initialView(): CaseView {
  try {
    return localStorage.getItem(VIEW_STORAGE_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}

const view = ref<CaseView>(initialView())
watch(view, (value) => {
  try {
    localStorage.setItem(VIEW_STORAGE_KEY, value)
  } catch {
    // The preference is optional when storage is unavailable.
  }
})

const expandedCaseIds = ref<Set<string>>(new Set())
const filePreviews = ref<Record<string, SubmissionCasePreview>>({})
const loadingPreviews = ref(new Set<string>())
const failedPreviews = ref(new Set<string>())
let previewController = new AbortController()
let previewGeneration = 0
const { t } = useI18n()
const selectedCaseId = ref<string | null>(null)
const caseDialog = ref<HTMLDialogElement | null>(null)
let lastFocusedTile: HTMLElement | null = null

function resetPreviewSession() {
  if (caseDialog.value?.open) caseDialog.value.close()
  previewController.abort()
  previewController = new AbortController()
  previewGeneration += 1
  filePreviews.value = {}
  loadingPreviews.value = new Set()
  failedPreviews.value = new Set()
  expandedCaseIds.value = new Set()
  selectedCaseId.value = null
}

watch(() => [props.submissionId, props.revisionId], resetPreviewSession)

watch(
  () => props.filesAvailable,
  (available) => {
    if (available === false) resetPreviewSession()
  },
)

onBeforeUnmount(() => {
  if (caseDialog.value?.open) caseDialog.value.close()
  previewController.abort()
})

async function loadPreviews(caseId: string) {
  if (props.filesAvailable === false) return
  const item = props.cases.find((item) => item.caseId === caseId)
  if (
    !item?.artifacts ||
    !Object.values(item.artifacts).some(
      (artifact) => artifact && artifact.preview === undefined,
    ) ||
    isCompilationCase(item) ||
    ['queued', 'running', 'pending'].includes(item.status) ||
    loadingPreviews.value.has(caseId) ||
    filePreviews.value[caseId]
  )
    return

  const controller = previewController
  const generation = previewGeneration
  loadingPreviews.value.add(caseId)
  failedPreviews.value.delete(caseId)
  try {
    const data = await submissionApi.casePreviews(
      props.submissionId,
      props.revisionId,
      caseId,
      controller.signal,
    )
    if (generation !== previewGeneration) return
    if (!data.artifacts) throw new Error('Missing case previews')
    filePreviews.value[caseId] = data
  } catch {
    if (!controller.signal.aborted && generation === previewGeneration)
      failedPreviews.value.add(caseId)
  } finally {
    if (generation === previewGeneration) loadingPreviews.value.delete(caseId)
  }
}

watch(
  () => props.cases,
  () => {
    for (const id of expandedCaseIds.value) void loadPreviews(id)
    if (selectedCaseId.value) void loadPreviews(selectedCaseId.value)
  },
)

function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

function formatMemory(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} GiB`
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MiB`
  return `${kb} KiB`
}

type Group = {
  name: string
  ordinal: number
  cases: SubmissionCaseResult[]
  score: number
  maxScore: number | undefined
}

const groups = computed<Group[]>(() => {
  const byGroup = new Map<string, Group>()
  const fallbackName = ''
  for (const item of props.cases) {
    const name = item.groupName ?? fallbackName
    const ordinal = item.groupOrdinal ?? 0
    let group = byGroup.get(name)
    if (!group) {
      // Keep the server score intact even when the grid hides skipped cases.
      const server = props.subtaskResults?.find((entry) => entry.name === name)
      group = {
        name,
        ordinal,
        cases: [],
        score: server?.score ?? 0,
        maxScore: server?.maxScore,
      }
      byGroup.set(name, group)
    }
    group.cases.push(item)
  }
  for (const group of byGroup.values()) {
    const server = props.subtaskResults?.find(
      (entry) => entry.name === group.name,
    )
    if (!server) {
      group.score = group.cases.reduce(
        (sum, item) => sum + (item.score ?? 0),
        0,
      )
      if (group.cases.every((item) => item.maxScore !== undefined)) {
        group.maxScore = group.cases.reduce(
          (sum, item) => sum + (item.maxScore ?? 0),
          0,
        )
      }
    }
    group.cases.sort((a, b) => a.caseNo - b.caseNo)
  }
  return Array.from(byGroup.values()).sort((a, b) => a.ordinal - b.ordinal)
})

function isCompilationCase(item: SubmissionCaseResult) {
  return (item.verdictCode ?? item.verdict) === 'compile_error'
}

function isSkipped(item: SubmissionCaseResult) {
  // Match VerdictBadge's legacy skipped/ignore spellings for old worker rows.
  const legacyVerdict = (item.verdict || item.status).trim()
  return (
    item.verdictCode === 'skipped' ||
    /^(skipped|ignore[d]?)$/i.test(legacyVerdict)
  )
}

function shortVerdict(item: SubmissionCaseResult): string {
  if (item.status === 'running') return t('submission.caseView.running')
  if (item.status === 'queued' || item.status === 'pending')
    return t('submission.caseView.pending')
  const labels: Record<string, string> = {
    accepted: 'AC',
    wrong_answer: 'WA',
    time_limit_exceeded: 'TLE',
    memory_limit_exceeded: 'MLE',
    runtime_error: 'RE',
    output_limit_exceeded: 'OLE',
    compile_error: 'CE',
    uke: 'UKE',
    system_error: 'UKE',
    pending: t('submission.caseView.pending'),
  }
  return labels[item.verdictCode ?? ''] ?? (item.verdict || item.status)
}

function checkerTooltip(item: SubmissionCaseResult) {
  if (props.filesAvailable === false) return undefined
  if (item.checkerMessage !== undefined) return item.checkerMessage
  return item.artifacts?.checkerOutput?.preview?.slice(0, 1024) || undefined
}

function toggleExpand(caseId: string) {
  if (props.filesAvailable === false) return
  const next = new Set(expandedCaseIds.value)
  if (next.has(caseId)) next.delete(caseId)
  else next.add(caseId)
  expandedCaseIds.value = next
  if (next.has(caseId)) void loadPreviews(caseId)
}

function openCase(item: SubmissionCaseResult, event: MouseEvent) {
  if (props.filesAvailable === false) return
  lastFocusedTile = event.currentTarget as HTMLElement
  selectedCaseId.value = item.caseId
  void loadPreviews(item.caseId)
  void nextTick(() => {
    if (
      selectedCaseId.value === item.caseId &&
      props.filesAvailable !== false &&
      caseDialog.value &&
      !caseDialog.value.open
    ) {
      caseDialog.value.showModal()
    }
  })
}

function closeCase() {
  if (caseDialog.value?.open) caseDialog.value.close()
  else handleDialogClose()
}

function handleDialogClose() {
  selectedCaseId.value = null
  const tile = lastFocusedTile
  lastFocusedTile = null
  if (tile?.isConnected && props.filesAvailable !== false)
    void nextTick(() => tile.focus())
}

function onDialogClick(event: MouseEvent) {
  const dialog = caseDialog.value
  if (event.target !== dialog || !dialog) return
  const bounds = dialog.getBoundingClientRect()
  const outside =
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  if (outside) closeCase()
}

function trapDialogTab(event: KeyboardEvent) {
  if (event.key !== 'Tab' || !caseDialog.value?.open) return
  const focusable = Array.from(
    caseDialog.value.querySelectorAll<HTMLElement>(
      'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((element) => element.getClientRects().length > 0)
  const first = focusable[0]
  const last = focusable.at(-1)
  if (!first || !last) return
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function retryPreviews(caseId: string) {
  delete filePreviews.value[caseId]
  void loadPreviews(caseId)
}

function previewsFailed(caseId: string) {
  return (
    failedPreviews.value.has(caseId) ||
    Object.values(filePreviews.value[caseId]?.artifacts ?? {}).some(
      (item) => item?.status === 'unavailable',
    )
  )
}

const selectedCase = computed(() =>
  props.cases.find((item) => item.caseId === selectedCaseId.value),
)
</script>

<template>
  <div class="case-list" :class="`case-list--${view}`">
    <div
      class="case-view-controls"
      role="group"
      :aria-label="$t('submission.caseView.controls')"
    >
      <button
        class="case-view-button"
        type="button"
        :aria-label="
          $t(
            view === 'grid'
              ? 'submission.caseView.list'
              : 'submission.caseView.grid',
          )
        "
        :title="
          $t(
            view === 'grid'
              ? 'submission.caseView.list'
              : 'submission.caseView.grid',
          )
        "
        :aria-pressed="view === 'grid'"
        @click="view = view === 'grid' ? 'list' : 'grid'"
      >
        <svg
          v-if="view === 'grid'"
          aria-hidden="true"
          viewBox="0 0 24 24"
          focusable="false"
        >
          <path d="M9 6h11M9 12h11M9 18h11" />
          <path d="M4 6h.01M4 12h.01M4 18h.01" />
        </svg>
        <svg v-else aria-hidden="true" viewBox="0 0 24 24" focusable="false">
          <rect x="3.5" y="3.5" width="6" height="6" rx="1" />
          <rect x="14.5" y="3.5" width="6" height="6" rx="1" />
          <rect x="3.5" y="14.5" width="6" height="6" rx="1" />
          <rect x="14.5" y="14.5" width="6" height="6" rx="1" />
        </svg>
      </button>
    </div>

    <section
      v-for="group in groups"
      :key="group.name || 'default'"
      class="card case-group"
    >
      <header class="case-group-head">
        <strong class="case-group-name">
          {{ group.name || $t('submission.defaultGroup') }}
        </strong>
        <span class="case-group-score">
          {{ formatScore(group.score) }}
          <template v-if="group.maxScore !== undefined">
            / {{ formatScore(group.maxScore) }}
          </template>
          pts
        </span>
      </header>

      <div v-show="view === 'grid'" class="case-grid">
        <button
          v-for="item in group.cases.filter((item) => !isSkipped(item))"
          :key="item.caseId"
          class="case-tile"
          :class="{ 'case-tile--running': item.status === 'running' }"
          type="button"
          :disabled="filesAvailable === false"
          :aria-label="`#${item.caseNo} ${shortVerdict(item)}`"
          :title="checkerTooltip(item)"
          :data-case-no="item.caseNo"
          @click="openCase(item, $event)"
        >
          <VerdictBadge
            class="case-tile-verdict"
            size="sm"
            :verdict-code="item.verdictCode"
            :verdict="item.verdict"
            :status="item.status"
            aria-hidden="true"
          />
          <span class="case-tile-no mono">#{{ item.caseNo }}</span>
          <span class="case-tile-status">{{ shortVerdict(item) }}</span>
          <span class="case-tile-stats">
            <span
              >{{ item.timeMs }} ms · {{ formatMemory(item.memoryKb) }}</span
            >
          </span>
        </button>
      </div>

      <div v-show="view === 'list'" class="case-list-rows">
        <div
          v-for="item in group.cases"
          :key="item.caseId"
          class="case-item"
          :class="{
            'case-item--open': expandedCaseIds.has(item.caseId),
            'case-item--running': item.status === 'running',
          }"
        >
          <button
            class="case-row"
            type="button"
            :disabled="filesAvailable === false"
            @click="toggleExpand(item.caseId)"
          >
            <span class="mono case-no">#{{ item.caseNo }}</span>
            <VerdictBadge
              size="sm"
              :verdict-code="item.verdictCode"
              :verdict="item.verdict"
              :status="item.status"
            />
            <span class="case-score">
              {{ formatScore(item.score) }}
              <template v-if="item.maxScore !== undefined"
                >/ {{ formatScore(item.maxScore) }}</template
              >
              pts
            </span>
            <span
              class="case-stat"
              :title="
                item.stageATimeMs !== undefined
                  ? $t('submission.communicationTiming', {
                      a: item.stageATimeMs,
                      b: item.stageBTimeMs ?? 0,
                      total: item.timeMs,
                    })
                  : undefined
              "
              >{{ item.timeMs }} ms</span
            >
            <span class="case-stat">{{ formatMemory(item.memoryKb) }}</span>
            <span
              v-if="filesAvailable !== false"
              class="case-toggle"
              aria-hidden="true"
              >{{ expandedCaseIds.has(item.caseId) ? '▴' : '▾' }}</span
            >
          </button>

          <SubmissionCaseDetail
            v-if="filesAvailable !== false && expandedCaseIds.has(item.caseId)"
            :item="item"
            :previews="filePreviews[item.caseId]"
            :loading="loadingPreviews.has(item.caseId)"
            :failed="previewsFailed(item.caseId)"
            :problem-slug="problemSlug"
            :submission-id="submissionId"
            :revision-id="revisionId"
            :testdata-downloads="testdataDownloads"
            @retry="retryPreviews(item.caseId)"
          />
        </div>
      </div>
    </section>

    <dialog
      v-if="selectedCase && filesAvailable !== false"
      ref="caseDialog"
      class="case-modal card"
      :aria-label="
        $t('submission.caseView.detailTitle', { caseNo: selectedCase.caseNo })
      "
      @close="handleDialogClose"
      @click="onDialogClick"
      @keydown="trapDialogTab"
    >
      <header class="case-modal-head">
        <h2>
          {{
            $t('submission.caseView.detailTitle', {
              caseNo: selectedCase.caseNo,
            })
          }}
        </h2>
        <button
          class="case-modal-close"
          type="button"
          autofocus
          :aria-label="$t('submission.caseView.close')"
          @click="closeCase"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      <div class="case-modal-summary">
        <VerdictBadge
          size="sm"
          :verdict-code="selectedCase.verdictCode"
          :verdict="selectedCase.verdict"
          :status="selectedCase.status"
        />
        <span>{{ selectedCase.timeMs }} ms</span>
        <span>{{ formatMemory(selectedCase.memoryKb) }}</span>
      </div>
      <SubmissionCaseDetail
        :item="selectedCase"
        :previews="filePreviews[selectedCase.caseId]"
        :loading="loadingPreviews.has(selectedCase.caseId)"
        :failed="previewsFailed(selectedCase.caseId)"
        :problem-slug="problemSlug"
        :submission-id="submissionId"
        :revision-id="revisionId"
        :testdata-downloads="testdataDownloads"
        @retry="retryPreviews(selectedCase.caseId)"
      />
    </dialog>
  </div>
</template>

<style scoped>
.case-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.case-view-controls {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
}

.case-view-button {
  display: inline-grid;
  width: 34px;
  height: 34px;
  place-items: center;
  color: inherit;
  background: color-mix(in srgb, currentColor 4%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 7px;
  cursor: pointer;
}

.case-view-button[aria-pressed='true'] {
  color: var(--accent, #4c6ef5);
  background: color-mix(in srgb, var(--accent, #4c6ef5) 13%, transparent);
  border-color: color-mix(in srgb, var(--accent, #4c6ef5) 50%, transparent);
}

.case-view-button:focus-visible,
.case-tile:focus-visible,
.case-modal-close:focus-visible {
  outline: 2px solid var(--accent, #4c6ef5);
  outline-offset: 2px;
}

.case-view-button svg,
.case-modal-close svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.case-group {
  padding: 10px 14px;
  min-width: 0;
}

.case-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0 8px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 10%, transparent);
}

.case-group-name {
  font-size: 14px;
}

.case-group-score {
  font-size: 14px;
  font-weight: 600;
  color: #4c6ef5;
}

.case-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(74px, 82px));
  gap: 8px;
  padding-top: 10px;
}

.case-tile {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1;
  min-width: 0;
  padding: 19px 3px 17px;
  overflow: hidden;
  color: var(--text-primary, inherit);
  font: inherit;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.case-tile:disabled {
  cursor: default;
}

.case-tile-verdict {
  position: absolute;
  inset: 0;
  display: block;
}

:deep(.verdict-badge.case-tile-verdict) {
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border-radius: 7px;
  color: #fff;
  border: 0;
  transition: filter 120ms ease;
}
:deep(.case-tile-verdict.verdict--accepted) {
  background: #23734e;
}
:deep(.case-tile-verdict.verdict--wrong) {
  background: #b4232a;
}
:deep(.case-tile-verdict.verdict--tle) {
  background: #8a5c00;
}
:deep(.case-tile-verdict.verdict--mle) {
  background: #9a4d00;
}
:deep(.case-tile-verdict.verdict--re) {
  background: #9b2670;
}
:deep(.case-tile-verdict.verdict--ce) {
  background: #515966;
}
:deep(.case-tile-verdict.verdict--se) {
  background: #9f252a;
}
:deep(.case-tile-verdict.verdict--running) {
  background: #0ea5e9;
}
:deep(.case-tile-verdict.verdict--queued),
:deep(.case-tile-verdict.verdict--skipped),
:deep(.case-tile-verdict.verdict--pending),
:deep(.case-tile-verdict.verdict--unknown) {
  background: #64748b;
}

.case-tile:hover :deep(.verdict-badge.case-tile-verdict),
.case-tile:focus-visible :deep(.verdict-badge.case-tile-verdict) {
  filter: brightness(1.08);
}

.case-tile-verdict :deep(.verdict-icon),
.case-tile-verdict :deep(.verdict-spinner),
.case-tile-verdict :deep(.verdict-label) {
  display: none;
}

.case-tile-no,
.case-tile-status,
.case-tile-stats {
  position: absolute;
  z-index: 1;
  pointer-events: none;
  color: #fff;
  text-shadow: 0 1px 2px rgb(0 0 0 / 75%);
}

.case-tile-no {
  top: 5px;
  left: 6px;
  max-width: calc(100% - 12px);
  overflow: hidden;
  font-size: 10px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-tile-status {
  top: 50%;
  left: 2px;
  right: 2px;
  transform: translateY(-50%);
  overflow: hidden;
  font-size: 21px;
  font-weight: 800;
  line-height: 1.1;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.case-tile-stats {
  right: 3px;
  bottom: 4px;
  left: 3px;
  display: block;
  padding: 2px 3px;
  align-items: center;
  overflow: hidden;
  font-size: 8px;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  white-space: nowrap;
}

.case-tile--running :deep(.verdict-badge.case-tile-verdict) {
  animation: case-running-pulse 1.4s ease-in-out infinite alternate;
}

@keyframes case-running-pulse {
  to {
    filter: brightness(1.15);
  }
}

.case-item--running {
  background: color-mix(in srgb, var(--accent, #4c6ef5) 8%, transparent);
  box-shadow: inset 3px 0 var(--accent, #4c6ef5);
}

.case-item--open {
  background: color-mix(in srgb, currentColor 3%, transparent);
  border-radius: 8px;
}

.case-row {
  display: grid;
  grid-template-columns: 44px 150px 110px 90px 110px 24px;
  gap: 8px;
  align-items: center;
  width: 100%;
  padding: 8px 6px;
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
}

.case-row:disabled {
  opacity: 1;
  cursor: default;
}

.case-no {
  font-weight: 600;
}

.case-score {
  font-size: 13px;
  font-weight: 600;
}

.case-stat {
  font-size: 13px;
  opacity: 0.8;
}

.case-toggle {
  opacity: 0.6;
  text-align: center;
}

.case-modal {
  width: min(940px, calc(100vw - 40px));
  max-height: min(88vh, 900px);
  overflow: auto;
  padding: 14px 16px 18px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: inherit;
  box-shadow: 0 18px 44px #00000033;
}

.case-modal::backdrop {
  background: rgb(0 0 0 / 58%);
}

.case-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.case-modal-head h2 {
  margin: 0;
  font-size: 17px;
}

.case-modal-close {
  display: inline-grid;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  place-items: center;
  color: inherit;
  border: 1px solid color-mix(in srgb, currentColor 15%, transparent);
  border-radius: 7px;
  background: transparent;
  cursor: pointer;
}

.case-modal-summary {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 6px;
  font-size: 13px;
}

.case-modal :deep(.case-detail) {
  padding-right: 0;
  padding-left: 0;
}

@media (max-width: 700px) {
  .case-grid {
    grid-template-columns: repeat(auto-fill, minmax(62px, 1fr));
    gap: 6px;
  }

  .case-tile-status {
    font-size: 19px;
  }

  .case-tile-stats {
    font-size: 8px;
  }

  .case-row {
    grid-template-columns: 32px minmax(0, 1fr) auto 20px;
  }
  .case-no {
    grid-column: 1;
    grid-row: 1 / 3;
  }
  .case-row > :nth-child(2) {
    grid-column: 2;
    grid-row: 1;
  }
  .case-score {
    grid-column: 3;
    grid-row: 1;
  }
  .case-row > :nth-child(4) {
    grid-column: 2;
    grid-row: 2;
  }
  .case-row > :nth-child(5) {
    grid-column: 3;
    grid-row: 2;
  }
  .case-toggle {
    grid-column: 4;
    grid-row: 1 / 3;
  }

  .case-modal {
    width: calc(100vw - 16px);
    max-height: 94vh;
    padding: 12px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .case-tile--running :deep(.verdict-badge.case-tile-verdict) {
    animation: none;
  }
}
</style>
