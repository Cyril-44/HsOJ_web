<script setup lang="ts">
import type { SubmissionView } from '../types'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { formatScore } from '../../../shared/format/score'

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
</script>

<template>
  <div
    class="submission-table"
    role="list"
  >
    <article
      v-for="item in items"
      :key="item.id"
      class="submission-row data-row"
      role="listitem"
    >
      <div class="record-problem">
        <span
          v-if="item.temporary"
          class="temporary-label"
        >{{
          $t('temporarySubmission.label')
        }}</span>
        <RouterLink
          v-else
          :to="problemLink(item)"
          class="problem-link"
        >
          <span class="mono">{{ item.problemSlug }}</span>
          <strong v-if="item.problemTitle">{{ item.problemTitle }}</strong>
        </RouterLink>
        <span class="record-language">{{ item.language }}</span>
      </div>
      <RouterLink
        class="record-user"
        :to="`/users/${item.userId}/profile`"
      >
        {{ resolve(item.userId) || item.userId.slice(0, 8) }}
      </RouterLink>
      <time
        class="record-time"
        :datetime="item.createdAt"
      >{{
        time(item.createdAt)
      }}</time>
      <RouterLink
        :to="`/submissions/${item.id}`"
        class="submission-result-link"
      >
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
          <strong class="record-score">{{ formatScore(item.currentRevision.score)
          }}<small v-if="item.currentRevision.maxScore !== undefined">
            / {{ formatScore(item.currentRevision.maxScore) }}</small></strong>
        </template>
        <span class="record-id mono">#{{ item.id.slice(0, 8) }}</span>
      </RouterLink>
      <div
        class="record-resource"
        :aria-label="$t('submission.totalTime')"
      >
        <strong>{{
          item.resultVisibility === 'compile_only'
            ? '—'
            : `${item.currentRevision.totalTimeMs} ms`
        }}</strong>
        <small>{{ $t('submission.maxTime') }}</small>
        <span>{{
          item.resultVisibility === 'compile_only'
            ? '—'
            : `${item.currentRevision.maxTimeMs ?? 0} ms`
        }}</span>
      </div>
      <div
        class="record-resource"
        :aria-label="$t('submission.peakMemory')"
      >
        <strong>{{
          item.resultVisibility === 'compile_only'
            ? '—'
            : `${(item.currentRevision.peakMemoryKb / 1024).toFixed(1)} MiB`
        }}</strong>
        <small>{{ $t('submission.peakMemory') }}</small>
      </div>
    </article>
    <slot />
  </div>
</template>

<style scoped>
.submission-table {
  min-width: 0;
}
.submission-row {
  display: grid;
  grid-template-columns: minmax(180px, 1.8fr) minmax(90px, 0.8fr) minmax(
      145px,
      1fr
    ) minmax(140px, 1.1fr) 84px 84px;
  gap: 16px;
  align-items: center;
  padding: 15px 18px;
}
.submission-row:last-of-type {
  border-bottom: 0;
}
.submission-row:hover {
  background: var(--surface-muted);
}
.problem-link {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 10px;
  text-decoration: none;
}
.record-problem,
.submission-result-link {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.record-problem strong,
.record-user {
  overflow-wrap: anywhere;
}
.record-language,
.record-time,
.record-id,
.record-resource small {
  color: var(--muted);
  font-size: 12px;
}
.submission-result-link {
  align-items: flex-start;
  text-decoration: none;
}
.record-score {
  font-size: 17px;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  color: var(--primary);
}
.record-score small {
  font-size: 12px;
  font-weight: 400;
  color: var(--muted);
}
.record-resource {
  display: flex;
  flex-direction: column;
  gap: 3px;
  align-self: stretch;
  justify-content: center;
  padding-left: 12px;
  border-left: 1px solid var(--border);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.record-resource strong {
  font-size: 13px;
  white-space: nowrap;
}
.record-user {
  font-size: 14px;
  text-decoration: none;
}
a:hover {
  color: var(--primary);
  text-decoration: underline;
}
@media (max-width: 1000px) {
  .submission-row {
    grid-template-columns: minmax(140px, 1.6fr) minmax(80px, 0.8fr) minmax(
        120px,
        1fr
      ) 80px 80px;
    gap: 12px;
  }
  .record-time {
    grid-column: 1 / 3;
    grid-row: 2;
  }
  .submission-result-link {
    grid-column: 3;
    grid-row: 1 / 3;
  }
  .record-resource {
    grid-row: 1 / 3;
  }
}
@media (max-width: 600px) {
  .submission-row {
    grid-template-columns: minmax(0, 1fr) 76px 76px;
    padding: 14px 12px;
    gap: 10px;
  }
  .record-problem {
    grid-column: 1 / 3;
  }
  .record-user {
    grid-column: 3;
    grid-row: 1;
  }
  .record-time {
    grid-column: 1 / -1;
    grid-row: 3;
  }
  .submission-result-link {
    grid-column: 1;
    grid-row: 2;
  }
  .record-resource {
    grid-row: 2;
  }
}
</style>
