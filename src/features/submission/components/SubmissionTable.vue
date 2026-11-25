<script setup lang="ts">
import type { SubmissionView } from '../types'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import UserIdentity from '../../../shared/components/UserIdentity.vue'
import AvatarImage from '../../file/AvatarImage.vue'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { formatScore } from '../../../shared/format/score'
import { formatCodeLengthKb } from '../../../shared/format/code-length'
import { languageDisplayName } from '../../problem/problem-languages'

const props = defineProps<{
  items: SubmissionView[]
  problemLinks?: Record<string, string>
}>()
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
  return resolveIdentity(item.userId)
}
function displayName(item: SubmissionView) {
  return identityOf(item)?.displayName || item.userId.slice(0, 8)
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
</script>

<template>
  <div class="submission-scroll">
    <div class="submission-table" role="list">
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
            <UserIdentity
              class="record-user"
              :user-id="item.userId"
              :display-name="identityOf(item)?.displayName"
              :role="identityOf(item)?.role"
              :tags="identityOf(item)?.tags"
              compact
            />
            <RouterLink :to="detail(item)" class="record-cell record-submitted">
              <time :datetime="item.createdAt">{{ time(item.createdAt) }}</time>
            </RouterLink>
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

        <div class="record-problem">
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

        <div class="record-metrics">
          <div class="record-metric-line">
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
          </div>
          <div class="record-metric-line">
            <RouterLink
              :to="detail(item)"
              class="record-cell record-code-length"
            ><span class="metric-caption">{{ $t('submission.codeLength') }}</span> {{ formatCodeLengthKb(item.codeBytes) }}</RouterLink>
            <RouterLink
              :to="detail(item)"
              class="record-cell record-language"
              :title="language(item.language)"
            ><span class="metric-caption">{{ $t('submission.languageFilter') }}</span> {{ language(item.language) }}</RouterLink>
          </div>
        </div>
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
.submission-row {
  display: grid;
  grid-template-columns: minmax(150px, 0.9fr) minmax(150px, 0.9fr) minmax(180px, 1.55fr) minmax(230px, 1.35fr);
  gap: 16px;
  align-items: center;
  min-height: 72px;
  min-width: 0;
  padding: 10px 14px;
  border-bottom: 1px solid var(--border);
  transition: background-color 120ms ease;
}
.submission-row:hover {
  background: var(--surface-muted);
}
.record-person,
.record-person-copy,
.record-problem,
.record-metrics {
  min-width: 0;
}
.record-person {
  display: flex;
  align-items: center;
  gap: 10px;
}
.record-avatar {
  display: grid;
  flex: 0 0 34px;
  width: 34px;
  height: 34px;
  overflow: hidden;
  place-items: center;
  border-radius: 50%;
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 14%, var(--surface));
  font-size: 14px;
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
  gap: 3px;
}
.record-user,
.record-submitted {
  min-width: 0;
  text-decoration: none;
}
.record-user {
  font-weight: 650;
}
.record-submitted {
  overflow-wrap: anywhere;
  line-height: 1.35;
}
.record-submitted,
.record-language,
.metric-caption {
  color: var(--muted);
  font-size: 11px;
}
.result-cell {
  display: flex;
  flex-direction: column;
  min-width: 0;
  align-items: flex-start;
  gap: 7px;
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
:deep(.result-cell .verdict--skipped),
:deep(.result-cell .verdict--pending),
:deep(.result-cell .verdict--unknown) { background: #566375; }
.record-score {
  color: var(--primary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
:deep(.verdict--accepted + .record-score) { color: #237a3e; }
:deep(.verdict--wrong + .record-score),
:deep(.verdict--re + .record-score),
:deep(.verdict--se + .record-score) { color: #b9332b; }
:global(:root[data-theme='dark'] .submission-row .verdict--accepted + .record-score) { color: #71d48f; }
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
.record-metrics {
  display: grid;
  justify-items: end;
  gap: 5px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.record-metric-line {
  display: flex;
  max-width: 100%;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 5px;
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
.record-language {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  white-space: nowrap;
}
.record-language {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.metric-caption {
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
@container (max-width: 820px) {
  .submission-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 8px 12px;
    padding: 10px 8px;
  }
  .record-problem {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .record-metrics {
    grid-column: 1 / -1;
    justify-items: start;
    grid-row: 3;
  }
  .record-metric-line {
    justify-content: flex-start;
  }
  .result-cell {
    align-items: flex-end;
  }
}
@container (max-width: 380px) {
  .record-metric-line {
    column-gap: 4px;
    font-size: 11px;
  }
  .metric-caption {
    white-space: normal;
  }
  .record-submitted {
    font-size: 10px;
  }
  .submission-row {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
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
