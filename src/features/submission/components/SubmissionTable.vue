<script setup lang="ts">
import type { SubmissionView } from '../types'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { formatScore } from '../../../shared/format/score'
import { languageDisplayName } from '../../problem/problem-languages'

const props = defineProps<{
  items: SubmissionView[]
  problemLinks?: Record<string, string>
}>()
const { resolve } = useUserNames()
function problemLink(item: SubmissionView) {
  return (
    props.problemLinks?.[item.problemSlug] ??
    `/problems/${encodeURIComponent(item.problemSlug)}`
  )
}
function time(value: string) {
  return new Date(value).toLocaleString()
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
        <div class="record-problem">
          <span v-if="item.temporary" class="temporary-label">
            {{ $t('temporarySubmission.label') }}
            <span class="mono record-slug">{{ item.problemSlug }}</span>
            <strong v-if="item.problemTitle" class="record-title">{{
              item.problemTitle
            }}</strong>
          </span>
          <RouterLink
            v-else
            :to="problemLink(item)"
            class="problem-link"
            :title="`${item.problemSlug}${item.problemTitle ? ` — ${item.problemTitle}` : ''}`"
          >
            <span class="mono record-slug">{{ item.problemSlug }}</span>
            <strong v-if="item.problemTitle" class="record-title">{{
              item.problemTitle
            }}</strong>
          </RouterLink>
        </div>
        <RouterLink
          class="record-user"
          :to="`/users/${item.userId}/profile`"
          :title="resolve(item.userId) || item.userId"
          >{{ resolve(item.userId) || item.userId.slice(0, 8) }}</RouterLink
        >
        <RouterLink :to="detail(item)" class="record-cell result-cell">
          <template v-if="item.resultVisibility === 'compile_only'">
            <span>{{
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
        <RouterLink :to="detail(item)" class="record-cell record-time">
          <span>{{
            item.resultVisibility === 'compile_only'
              ? '—'
              : `${item.currentRevision.totalTimeMs} ms`
          }}</span>
          <small>
            · {{ $t('submission.maxTime') }}:
            {{
              item.resultVisibility === 'compile_only'
                ? '—'
                : `${item.currentRevision.maxTimeMs ?? 0} ms`
            }}</small
          >
        </RouterLink>
        <RouterLink :to="detail(item)" class="record-cell record-memory">
          {{
            item.resultVisibility === 'compile_only'
              ? '—'
              : `${(item.currentRevision.peakMemoryKb / 1024).toFixed(1)} MiB`
          }}
        </RouterLink>
        <RouterLink :to="detail(item)" class="record-cell record-submitted">
          <time :datetime="item.createdAt">{{ time(item.createdAt) }}</time>
        </RouterLink>
        <RouterLink
          :to="detail(item)"
          class="record-cell record-language"
          :title="language(item.language)"
          >{{ language(item.language) }}</RouterLink
        >
      </article>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.submission-scroll {
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-inline: contain;
}
.submission-table {
  min-width: 0;
}
.submission-row {
  display: grid;
  grid-template-columns: minmax(232px, 1.45fr) minmax(90px, 0.85fr) minmax(
      130px,
      1fr
    ) minmax(170px, 1.3fr) 90px minmax(120px, 1fr) minmax(65px, 0.48fr);
  gap: 8px;
  align-items: center;
  min-height: 52px;
  padding: 7px 10px;
  white-space: nowrap;
}
.submission-row:hover {
  background: var(--surface-muted);
}
.record-problem,
.result-cell {
  min-width: 0;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 7px;
  white-space: nowrap;
}
.problem-link {
  display: flex;
  min-width: 0;
  gap: 7px;
  text-decoration: none;
}
.record-slug,
.record-title,
.record-user,
.record-cell {
  overflow: hidden;
  text-overflow: ellipsis;
}
.record-slug {
  flex: 0 0 auto;
}
.record-title {
  min-width: 0;
}
.record-language,
.record-time small,
.record-id {
  color: var(--muted);
  font-size: 11px;
}
.record-user {
  text-decoration: none;
}
.record-cell {
  display: block;
  color: inherit;
  text-decoration: none;
}
.record-time small {
  display: inline;
}
.record-score {
  color: var(--primary);
  font-variant-numeric: tabular-nums;
}
.record-score small {
  color: var(--muted);
  font-size: 11px;
  font-weight: 400;
}
.record-memory,
.record-submitted,
.record-time {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
a:hover {
  color: var(--primary);
  text-decoration: underline;
}
</style>
