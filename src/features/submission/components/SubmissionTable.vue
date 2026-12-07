<script setup lang="ts">
import type { SubmissionView } from '../types'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import UserIdentity from '../../../shared/components/UserIdentity.vue'
import AvatarImage from '../../file/AvatarImage.vue'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { formatScore } from '../../../shared/format/score'
import { formatCodeLengthKb } from '../../../shared/format/code-length'
import { languageDisplayName } from '../../problem/problem-languages'
import {
  columnSortState,
  toggleColumnSort,
  type SortRule,
  type SubmissionSortField,
} from '../sort'

const props = withDefaults(
  defineProps<{
    items: SubmissionView[]
    problemLinks?: Record<string, string>
    showProblem?: boolean
    sortable?: boolean
    sortRules?: SortRule[]
  }>(),
  {
    problemLinks: undefined,
    showProblem: true,
    sortable: false,
    sortRules: () => [],
  },
)
const emit = defineEmits<{ 'update:sortRules': [value: SortRule[]] }>()
const { resolveIdentity } = useUserNames()
function problemLink(item: SubmissionView) {
  return (
    props.problemLinks?.[item.problemSlug] ??
    `/problems/${encodeURIComponent(item.problemSlug)}`
  )
}
function time(value: string) {
  return new Date(value).toLocaleString(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}
function identityOf(item: SubmissionView) {
  return item.batchContestant ? null : resolveIdentity(item.userId)
}
function displayName(item: SubmissionView) {
  return (
    item.batchContestant ||
    identityOf(item)?.displayName ||
    item.userId.slice(0, 8)
  )
}
function initials(name: string) {
  return name.trim().slice(0, 1).toLocaleUpperCase() || '?'
}
function language(ref: string) {
  if (!ref || ref === 'output_only') return '—'
  const [name, version] = ref.split('/')
  if (name === 'pascal' && version === 'fpc') return 'Pascal'
  return `${languageDisplayName(name || ref)} ${version || ''}`.trim()
}
function detail(item: SubmissionView) {
  return `/submissions/${item.id}`
}
function sortInfo(field: SubmissionSortField) {
  return columnSortState(props.sortRules, field)
}
function ariaSortFor(
  field?: SubmissionSortField,
): 'ascending' | 'descending' | 'none' | undefined {
  if (!props.sortable || !field) return undefined
  const state = sortInfo(field)
  if (!state.active) return 'none'
  return state.direction === 'asc' ? 'ascending' : 'descending'
}
function onHeaderSort(field: SubmissionSortField) {
  if (!props.sortable) return
  emit('update:sortRules', toggleColumnSort(props.sortRules, field))
}
type HeaderCol = {
  key: string
  labelKey: string
  field?: SubmissionSortField
  align?: 'start' | 'end'
}
const headerCols: HeaderCol[] = [
  { key: 'person', labelKey: 'submission.submitter', align: 'start' },
  {
    key: 'result',
    labelKey: 'submission.statusFilter',
    field: 'score',
    align: 'start',
  },
  { key: 'problem', labelKey: 'submission.problem', align: 'start' },
  {
    key: 'totalTime',
    labelKey: 'submission.totalTime',
    field: 'totalTimeMs',
    align: 'end',
  },
  {
    key: 'maxTime',
    labelKey: 'submission.maxTime',
    field: 'maxTimeMs',
    align: 'end',
  },
  {
    key: 'peakMemory',
    labelKey: 'submission.peakMemory',
    field: 'peakMemoryKb',
    align: 'end',
  },
  {
    key: 'codeLength',
    labelKey: 'submission.codeLength',
    field: 'codeBytes',
    align: 'end',
  },
  {
    key: 'language',
    labelKey: 'submission.languageFilter',
    field: 'language',
    align: 'end',
  },
  {
    key: 'submittedAt',
    labelKey: 'submission.submittedAt',
    field: 'createdAt',
    align: 'end',
  },
]
</script>

<template>
  <div class="submission-scroll">
    <div
      class="submission-table"
      :class="
        showProblem
          ? 'submission-table--with-problem'
          : 'submission-table--single-problem'
      "
      role="list"
    >
      <div
        class="submission-head data-row data-head"
        role="row"
      >
        <template
          v-for="col in headerCols"
          :key="col.key"
        >
          <div
            v-if="col.key !== 'problem' || showProblem"
            class="head-cell"
            :class="`head-cell--${col.align ?? 'start'}`"
            :aria-sort="ariaSortFor(col.field)"
          >
            <button
              v-if="sortable && col.field"
              type="button"
              class="sort-header-btn"
              :class="{
                'sort-header-btn--active': sortInfo(col.field).active,
                'sort-header-btn--primary': sortInfo(col.field).priority === 1,
              }"
              :data-sort-field="col.field"
              @click="onHeaderSort(col.field)"
            >
              <span>{{ $t(col.labelKey) }}</span>
              <span
                v-if="
                  sortRules.length > 1 && sortInfo(col.field).priority !== null
                "
                class="sort-header-priority"
              >{{ sortInfo(col.field).priority }}</span>
              <span
                class="sort-header-arrow"
                aria-hidden="true"
              >{{
                sortInfo(col.field).active
                  ? sortInfo(col.field).direction === 'asc'
                    ? '↑'
                    : '↓'
                  : '↕'
              }}</span>
            </button>
            <span v-else>{{ $t(col.labelKey) }}</span>
          </div>
        </template>
      </div>

      <article
        v-for="item in items"
        :key="item.id"
        class="submission-row data-row"
        role="listitem"
      >
        <div class="record-person">
          <span class="record-avatar" aria-hidden="true">
            <AvatarImage
              v-if="identityOf(item)?.avatarUrl"
              :source="identityOf(item)?.avatarUrl"
              class="record-avatar-img"
              alt=""
            >
              {{ initials(displayName(item)) }}
            </AvatarImage>
            <template v-else>{{ initials(displayName(item)) }}</template>
          </span>
          <div class="record-person-copy">
            <span
              v-if="item.batchContestant"
              class="record-user batch-contestant-submitter"
              >{{ item.batchContestant }}</span
            >
            <UserIdentity
              v-else
              class="record-user"
              :user-id="item.userId"
              :display-name="identityOf(item)?.displayName"
              :role="identityOf(item)?.role"
              :tags="identityOf(item)?.tags"
              compact
            />
          </div>
        </div>

        <RouterLink :to="detail(item)" class="record-cell result-cell">
          <template v-if="item.resultVisibility === 'compile_only'">
            <span class="compile-status">{{
              $t(
                `contest.compilation.${item.currentRevision.compilationStatus || 'pending'}`,
              )
            }}</span>
          </template>
          <template v-else>
            <VerdictBadge
              size="sm"
              :status="item.currentRevision.status"
              :verdict="item.currentRevision.verdict"
              :verdict-code="item.currentRevision.verdictCode"
            />
            <strong class="record-score"
              >{{ formatScore(item.currentRevision.score)
              }}<small v-if="item.currentRevision.maxScore !== undefined">
                / {{ formatScore(item.currentRevision.maxScore) }}</small
              ></strong
            >
          </template>
        </RouterLink>

        <div
          v-if="showProblem"
          class="record-problem"
        >
          <span v-if="item.temporary" class="temporary-label">
            {{ $t('temporarySubmission.label') }}
            <span class="problem-copy">
              <span class="mono record-slug" :class="{ 'record-slug--with-title': item.problemTitle }">{{ item.problemSlug }}</span>
              <strong v-if="item.problemTitle" class="record-title">{{ item.problemTitle }}</strong>
            </span>
          </span>
          <RouterLink
            v-else
            :to="problemLink(item)"
            class="problem-link"
            :title="`${item.problemSlug}${item.problemTitle ? ` — ${item.problemTitle}` : ''}`"
          >
            <span class="mono record-slug" :class="{ 'record-slug--with-title': item.problemTitle }">{{ item.problemSlug }}</span>
            <strong v-if="item.problemTitle" class="record-title">{{ item.problemTitle }}</strong>
          </RouterLink>
        </div>

        <RouterLink :to="detail(item)" class="record-cell record-time">
          <span class="metric-caption">{{ $t('submission.totalTime') }}</span>
          {{ item.resultVisibility === 'compile_only' ? '—' : `${item.currentRevision.totalTimeMs} ms` }}
        </RouterLink>

        <RouterLink :to="detail(item)" class="record-cell record-longest-time">
          <span class="metric-caption">{{ $t('submission.maxTime') }}</span>
          {{ item.resultVisibility === 'compile_only' ? '—' : `${item.currentRevision.maxTimeMs ?? 0} ms` }}
        </RouterLink>

        <RouterLink :to="detail(item)" class="record-cell record-memory">
          <span class="metric-caption">{{ $t('submission.peakMemory') }}</span>
          {{
            item.resultVisibility === 'compile_only'
              ? '—'
              : `${(item.currentRevision.peakMemoryKb / 1024).toFixed(1)} MiB`
          }}
        </RouterLink>

        <RouterLink
          :to="detail(item)"
          class="record-cell record-code-length"
        ><span class="metric-caption">{{ $t('submission.codeLength') }}</span> {{ formatCodeLengthKb(item.codeBytes) }}</RouterLink>

        <RouterLink
          :to="detail(item)"
          class="record-cell record-language"
          :title="language(item.language)"
        ><span class="metric-caption">{{ $t('submission.languageFilter') }}</span> {{ language(item.language) }}</RouterLink>

        <RouterLink :to="detail(item)" class="record-cell record-submitted">
          <span class="metric-caption">{{ $t('submission.submittedAt') }}</span>
          <time :datetime="item.createdAt">{{ time(item.createdAt) }}</time>
        </RouterLink>
      </article>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.submission-scroll {
  max-width: 100%;
  overflow-x: hidden;
  container-type: inline-size;
}
.submission-table {
  min-width: 0;
}
.submission-head,
.submission-row {
  display: grid;
  gap: 10px;
  align-items: center;
  min-width: 0;
}
.submission-table--with-problem .submission-head,
.submission-table--with-problem .submission-row {
  gap: 8px;
  grid-template-columns:
    minmax(112px, 0.95fr)
    minmax(126px, 0.92fr)
    minmax(138px, 1.2fr)
    minmax(60px, 0.52fr)
    minmax(66px, 0.56fr)
    minmax(72px, 0.62fr)
    minmax(66px, 0.56fr)
    minmax(62px, 0.52fr)
    minmax(154px, 1.05fr);
}
.submission-table--single-problem .submission-head,
.submission-table--single-problem .submission-row {
  grid-template-columns:
    minmax(125px, 1.15fr)
    minmax(135px, 1.1fr)
    minmax(66px, 0.58fr)
    minmax(72px, 0.62fr)
    minmax(78px, 0.68fr)
    minmax(74px, 0.62fr)
    minmax(68px, 0.58fr)
    minmax(136px, 0.95fr);
}
.submission-head {
  min-height: 36px;
  padding: 6px 14px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 600;
  text-transform: none;
  letter-spacing: 0;
}
.head-cell {
  display: flex;
  min-width: 0;
  align-items: center;
}
.head-cell--end {
  justify-content: flex-end;
  text-align: right;
}
.sort-header-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 6px;
  margin: -2px -6px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.sort-header-btn:hover {
  color: var(--text);
  background: color-mix(in srgb, var(--primary) 10%, transparent);
}
.sort-header-btn:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
.sort-header-btn--active {
  color: var(--primary);
}
.sort-header-priority {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary) 16%, transparent);
  color: var(--primary);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}
.sort-header-arrow {
  font-size: 11px;
  opacity: 0.7;
}
.sort-header-btn--active .sort-header-arrow {
  opacity: 1;
}
.submission-row {
  min-height: 60px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  transition: background-color 120ms ease;
}
.submission-row:hover {
  background: var(--surface-muted);
}
.record-person,
.record-person-copy,
.record-problem {
  min-width: 0;
}
.record-person {
  display: flex;
  align-items: center;
  gap: 10px;
}
.record-avatar {
  display: grid;
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  overflow: hidden;
  place-items: center;
  border-radius: 50%;
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 14%, var(--surface));
  font-size: 13px;
  font-weight: 700;
}
.record-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.record-person-copy {
  display: grid;
  gap: 2px;
}
.record-user {
  min-width: 0;
  text-decoration: none;
  font-weight: 650;
}
.result-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  align-items: flex-start;
  gap: 5px;
  text-decoration: none;
}
:deep(.result-cell .verdict-badge) {
  max-width: 100%;
  padding: 3px 9px;
  border: 0;
  border-radius: 3px;
  color: white;
}
:deep(.result-cell .verdict-label) {
  overflow: hidden;
  text-overflow: ellipsis;
}
:deep(.result-cell .verdict--accepted) { background: #237a3e; }
:deep(.result-cell .verdict--wrong),
:deep(.result-cell .verdict--re),
:deep(.result-cell .verdict--se) { background: #b9332b; }
:deep(.result-cell .verdict--tle),
:deep(.result-cell .verdict--mle) { background: #8f5d00; }
:deep(.result-cell .verdict--ce) { background: #566375; }
:deep(.result-cell .verdict--running) {
  background: #38bdf8;
  color: #082f49;
}
:deep(.result-cell .verdict--queued),
:deep(.result-cell .verdict--skipped),
:deep(.result-cell .verdict--pending),
:deep(.result-cell .verdict--unknown) { background: #64748b; }
.record-score {
  color: var(--primary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
:deep(.verdict--accepted + .record-score) { color: #237a3e; }
:deep(.verdict--running + .record-score) { color: #0284c7; }
:deep(.verdict--wrong + .record-score),
:deep(.verdict--re + .record-score),
:deep(.verdict--se + .record-score) { color: #b9332b; }
:global(:root[data-theme='dark'] .submission-row .verdict--accepted + .record-score) { color: #71d48f; }
:global(:root[data-theme='dark'] .submission-row .verdict--running + .record-score) { color: #38bdf8; }
:global(:root[data-theme='dark'] .submission-row .verdict--wrong + .record-score),
:global(:root[data-theme='dark'] .submission-row .verdict--re + .record-score),
:global(:root[data-theme='dark'] .submission-row .verdict--se + .record-score) { color: #ff8177; }
.record-score small {
  color: var(--muted);
  font-size: 11px;
  font-weight: 400;
}
.compile-status {
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.problem-link,
.temporary-label,
.problem-copy {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 7px;
}
.problem-link {
  color: inherit;
  text-decoration: none;
}
.record-slug {
  flex: 0 0 auto;
  max-width: 100%;
  font-weight: 700;
}
.record-slug--with-title {
  max-width: 44%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.record-title {
  min-width: 0;
  overflow: hidden;
  color: var(--primary);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.temporary-label {
  flex-wrap: wrap;
  color: var(--muted);
  font-size: 11px;
}
.problem-copy {
  overflow: hidden;
  color: var(--text);
  font-size: 14px;
}
.record-cell {
  min-width: 0;
  color: inherit;
  text-decoration: none;
}
.record-time,
.record-longest-time,
.record-memory,
.record-code-length,
.record-language,
.record-submitted {
  display: inline-flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 4px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.record-language {
  max-width: 100%;
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
}
.record-submitted {
  color: var(--muted);
  line-height: 1.35;
  white-space: normal;
  text-align: right;
}
.metric-caption {
  display: none;
  color: var(--muted);
  font-size: 10px;
  font-weight: 400;
}
a:focus-visible {
  border-radius: 3px;
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
a:hover {
  color: var(--primary);
  text-decoration: underline;
}
@container (max-width: 960px) {
  .submission-table--with-problem .submission-head {
    display: none;
  }
  .submission-table--with-problem .submission-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 8px;
  }
  .submission-table--with-problem .record-person {
    flex: 1 1 55%;
    order: 1;
  }
  .submission-table--with-problem .result-cell {
    flex: 0 0 auto;
    margin-left: auto;
    align-items: flex-end;
    order: 2;
  }
  .submission-table--with-problem .record-problem {
    flex: 1 0 100%;
    order: 3;
  }
  .submission-table--with-problem .record-time,
  .submission-table--with-problem .record-longest-time,
  .submission-table--with-problem .record-memory,
  .submission-table--with-problem .record-code-length,
  .submission-table--with-problem .record-language,
  .submission-table--with-problem .record-submitted {
    flex: 0 0 auto;
    justify-content: flex-start;
    text-align: left;
    order: 4;
  }
  .submission-table--with-problem .metric-caption {
    display: inline;
  }
}
@container (max-width: 820px) {
  .submission-table--single-problem .submission-head {
    display: none;
  }
  .submission-table--single-problem .submission-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    padding: 10px 8px;
  }
  .submission-table--single-problem .record-person {
    flex: 1 1 55%;
    order: 1;
  }
  .submission-table--single-problem .result-cell {
    flex: 0 0 auto;
    margin-left: auto;
    align-items: flex-end;
    order: 2;
  }
  .submission-table--single-problem .record-time,
  .submission-table--single-problem .record-longest-time,
  .submission-table--single-problem .record-memory,
  .submission-table--single-problem .record-code-length,
  .submission-table--single-problem .record-language,
  .submission-table--single-problem .record-submitted {
    flex: 0 0 auto;
    justify-content: flex-start;
    text-align: left;
    order: 3;
  }
  .submission-table--single-problem .metric-caption {
    display: inline;
  }
}
@container (max-width: 380px) {
  .submission-row {
    column-gap: 8px;
  }
  .metric-caption {
    white-space: normal;
  }
  .record-submitted {
    font-size: 11px;
  }
  .record-avatar {
    flex-basis: 26px;
    width: 26px;
    height: 26px;
    font-size: 12px;
  }
  .record-person {
    gap: 6px;
  }
}
</style>
