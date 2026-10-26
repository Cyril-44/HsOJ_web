<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { formatScore } from '../shared/format/score'
import { computed, onMounted, ref } from 'vue'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { useDomain } from '../shared/domain/useDomain'
import { getApiErrorMessage } from '../shared/api/http'
import VerdictBadge from '../shared/components/VerdictBadge.vue'

/**
 * 团队提交记录页（团队页「提交记录」选项卡）：
 * scope=team&teamId（designed）——本团队的完整提交流：团队成员的个人提交
 * + 团队主体提交，仅本团队可见（成员/管理员）。默认「全部」，可按
 * 个人 / 团队主体细分（按返回的 teamId 客户端区分）。
 */
const { domainId, role } = useDomain()

const submissions = ref<SubmissionView[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const subjectFilter = ref<'all' | 'personal' | 'team'>('all')

const FILTERS: Array<{ value: 'all' | 'personal' | 'team'; labelKey: string }> =
  [
    { value: 'all', labelKey: 'problem.all' },
    { value: 'personal', labelKey: 'submission.scope.mine' },
    { value: 'team', labelKey: 'team.subjectTeam' },
  ]

/** 团队主体提交：submission.teamId == 本团队；个人提交：零 UUID/空。 */
function isTeamSubject(item: SubmissionView): boolean {
  return item.teamId === domainId.value
}

const filtered = computed(() => {
  if (subjectFilter.value === 'all') return submissions.value
  if (subjectFilter.value === 'team') {
    return submissions.value.filter((item) => isTeamSubject(item))
  }
  return submissions.value.filter((item) => !isTeamSubject(item))
})

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    submissions.value = (
      await submissionApi.list({ scope: 'team', teamId: domainId.value })
    ).items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

/** 主体标签：团队主体 / 个人（作者 UUID 前缀）。 */
function subjectLabel(item: SubmissionView): { key: string; userId?: string } {
  if (isTeamSubject(item)) return { key: 'team.subjectTeam' }
  return { key: '', userId: item.userId }
}

const canView = computed(() => role.value !== 'guest')

onMounted(() => {
  if (canView.value) void load()
})
</script>

<template>
  <section class="page team-submissions">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('domain.team') }}
        </p>
        <h1>{{ $t('team.tabs.submissions') }}</h1>
      </div>
      <button class="secondary" type="button" @click="load">
        {{ $t('common.retry') }}
      </button>
    </div>

    <div v-if="!canView" class="card status-card">
      {{ $t('team.forbidden') }}
    </div>

    <template v-else>
      <div class="card submission-scope-bar">
        <button
          v-for="filter in FILTERS"
          :key="filter.value"
          :class="[
            'submission-scope-tab',
            { active: subjectFilter === filter.value },
          ]"
          type="button"
          @click="subjectFilter = filter.value"
        >
          {{ $t(filter.labelKey) }}
        </button>
        <span class="muted scope-hint">{{ $t('team.submissionsHint') }}</span>
      </div>

      <div v-if="isLoading" class="card status-card">
        {{ $t('common.loading') }}
      </div>
      <div v-else-if="filtered.length === 0" class="card status-card">
        {{ $t('common.empty') }}
      </div>
      <div v-else class="card data-table">
        <div class="data-row data-head team-sub-grid">
          <span>{{ $t('submission.subject') }}</span>
          <span>{{ $t('problem.slug') }}</span>
          <span>{{ $t('problemSubmit.language') }}</span>
          <span>{{ $t('problem.state') }}</span>
          <span>{{ $t('submission.totalScore') }}</span>
          <span>{{ $t('submission.totalTime') }}</span>
          <span>{{ $t('submission.maxTime') }}</span>
          <span>{{ $t('submission.peakMemory') }}</span>
          <span />
        </div>
        <RouterLink
          v-for="item in filtered"
          :key="item.id"
          class="data-row team-sub-grid"
          :to="`/submissions/${item.id}`"
        >
          <span>
            <span v-if="subjectLabel(item).key" class="team-subject-badge">{{
              $t(subjectLabel(item).key)
            }}</span>
            <span v-else class="mono">{{
              (subjectLabel(item).userId ?? '').slice(0, 8)
            }}</span>
          </span>
          <span class="mono">{{ item.problemSlug }}</span>
          <span>{{ item.language }}</span>
          <span>
            <VerdictBadge
              v-if="item.resultVisibility !== 'compile_only'"
              size="sm"
              :verdict-code="item.currentRevision.verdictCode"
              :verdict="item.currentRevision.verdict"
              :status="item.currentRevision.status"
            />
            <span v-else class="muted">{{
              $t('contest.resultsHiddenShort')
            }}</span>
          </span>
          <span>{{
            item.resultVisibility === 'compile_only'
              ? '—'
              : `${formatScore(item.currentRevision.score)} pts`
          }}</span>
          <span>{{
            item.resultVisibility === 'compile_only'
              ? '—'
              : `${item.currentRevision.totalTimeMs} ms`
          }}</span>
          <span>{{
            item.resultVisibility === 'compile_only'
              ? '—'
              : `${item.currentRevision.maxTimeMs ?? 0} ms`
          }}</span>
          <span>{{
            item.resultVisibility === 'compile_only'
              ? '—'
              : `${Math.round(item.currentRevision.peakMemoryKb / 1024)} MiB`
          }}</span>
          <span>{{ $t('common.view') }}</span>
        </RouterLink>
      </div>
    </template>
  </section>
</template>

<style scoped>
.team-submissions {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.team-sub-grid {
  grid-template-columns: 90px 1.1fr 0.7fr 1.2fr 0.8fr 0.7fr 0.7fr 0.8fr auto;
}

.submission-scope-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
}

.submission-scope-tab {
  padding: 6px 16px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  background: none;
  font: inherit;
  color: inherit;
  cursor: pointer;
}

.submission-scope-tab.active {
  background: color-mix(in srgb, #4c6ef5 12%, transparent);
  color: #4c6ef5;
  border-color: #4c6ef5;
  font-weight: 600;
}

.scope-hint {
  margin-left: auto;
  font-size: 12px;
}

.team-subject-badge {
  font-size: 12px;
  padding: 1px 10px;
  border-radius: 999px;
  color: #4c6ef5;
  border: 1px solid #4c6ef5;
}
</style>
