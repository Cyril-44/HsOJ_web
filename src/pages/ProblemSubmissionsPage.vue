<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { useDomain } from '../shared/domain/useDomain'
import { getApiErrorMessage } from '../shared/api/http'
import VerdictBadge from '../shared/components/VerdictBadge.vue'

/**
 * 题目提交记录页（域感知）：某道题的公开提交记录 + 我的提交切换。
 * 团队域下额外提供「本团队」过滤（teamId）。
 */
const route = useRoute()
const { domainPath, domainId, kind } = useDomain()

const slug = computed(() => String(route.params.slug ?? ''))

type ScopeTab = 'public' | 'mine' | 'team'
const scope = ref<ScopeTab>('public')

const submissions = ref<SubmissionView[]>([])
const isLoading = ref(true)
const errorMessage = ref('')

const SCOPE_TABS: Array<{ value: ScopeTab; labelKey: string }> = [
  { value: 'public', labelKey: 'submission.scope.public' },
  { value: 'mine', labelKey: 'submission.scope.mine' },
]
if (kind.value === 'team') {
  SCOPE_TABS.push({ value: 'team', labelKey: 'submission.scope.team' })
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    submissions.value = (
      await submissionApi.list({
        problemSlug: slug.value,
        scope: scope.value === 'team' ? 'team' : scope.value,
        teamId: scope.value === 'team' ? domainId.value : undefined,
      })
    ).items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

function switchScope(next: ScopeTab) {
  scope.value = next
  void load()
}

onMounted(load)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath(`/problems/${slug}`)"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <p class="eyebrow mono">
          {{ slug }}
        </p>
        <h1>{{ $t('problem.submissions') }}</h1>
      </div>
    </div>

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>

    <div class="card submission-scope-bar">
      <button
        v-for="tab in SCOPE_TABS"
        :key="tab.value"
        :class="['submission-scope-tab', { active: scope === tab.value }]"
        type="button"
        @click="switchScope(tab.value)"
      >
        {{ $t(tab.labelKey) }}
      </button>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="submissions.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>
    <div
      v-else
      class="card data-table"
    >
      <div class="data-row data-head problem-sub-grid">
        <span>{{ $t('adminUsers.user') }}</span>
        <span>{{ $t('problemSubmit.language') }}</span>
        <span>{{ $t('problem.state') }}</span>
        <span>{{ $t('submission.totalScore') }}</span>
        <span>{{ $t('submission.totalTime') }}</span>
        <span>{{ $t('submission.totalMemory') }}</span>
        <span />
      </div>
      <RouterLink
        v-for="item in submissions"
        :key="item.id"
        class="data-row problem-sub-grid"
        :to="`/submissions/${item.id}`"
      >
        <span class="mono">{{ item.userId.slice(0, 8) }}</span>
        <span>{{ item.language }}</span>
        <span>
          <VerdictBadge
            size="sm"
            :verdict-code="item.currentRevision.verdictCode"
            :verdict="item.currentRevision.verdict"
            :status="item.currentRevision.status"
          />
        </span>
        <span>{{ item.currentRevision.score }} pts</span>
        <span>{{ item.currentRevision.totalTimeMs }} ms</span>
        <span>{{ Math.round(item.currentRevision.peakMemoryKb / 1024) }} MiB</span>
        <span>{{ $t('common.view') }}</span>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.problem-sub-grid {
  grid-template-columns: 0.9fr 0.7fr 1.3fr 0.9fr 0.8fr 0.9fr auto;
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
</style>
