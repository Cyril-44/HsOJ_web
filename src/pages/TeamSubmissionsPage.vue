<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { submissionApi } from '../features/submission/api'
import type { SubmissionView } from '../features/submission/types'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { getApiErrorMessage } from '../shared/api/http'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'
import SubmissionTable from '../features/submission/components/SubmissionTable.vue'

/** 团队提交：服务端按团队成员流、个人/团队主体筛选并分页。 */
const { teamId, teamRole } = useWorkspace()
const route = useRoute()
const router = useRouter()

const errorMessage = useNotificationMessage('error')
const subjectFilter = ref<'all' | 'personal' | 'team'>('all')

const FILTERS: Array<{ value: 'all' | 'personal' | 'team'; labelKey: string }> =
  [
    { value: 'all', labelKey: 'problem.all' },
    { value: 'personal', labelKey: 'submission.scope.mine' },
    { value: 'team', labelKey: 'team.subjectTeam' },
  ]

const {
  items: submissions,
  isLoading,
  page,
  pageCount,
  total,
  go,
  load: loadPage,
} = useServerPagination<SubmissionView>({
  kind: 'submissions',
  urlSync: { route, router },
  fetchPage: (page, pageSize) =>
    submissionApi
      .listPaged({
        scope: 'team',
        teamId: teamId.value ?? '',
        subject: subjectFilter.value,
        page,
        pageSize,
      })
      .then((result) => {
        errorMessage.value = ''
        return result
      })
      .catch((cause) => {
        errorMessage.value = getApiErrorMessage(cause)
        throw cause
      }),
})
function load() {
  return loadPage(1)
}
watch(subjectFilter, () => void loadPage(1))
const canView = computed(() => teamRole.value !== 'guest')

watch(
  canView,
  (allowed) => {
    if (allowed) void loadPage()
  },
  { immediate: true },
)
</script>

<template>
  <section class="page team-submissions">
    <div class="page-heading">
      <div>
        <h1>{{ $t('team.tabs.submissions') }}</h1>
      </div>
      <button
        class="secondary"
        type="button"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <div
      v-if="!canView"
      class="card status-card"
    >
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
        <SubmissionTable :items="submissions" />
      </div>
      <PaginationBar
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="go"
      />
    </template>
  </section>
</template>

<style scoped>
.team-submissions {
  display: flex;
  flex-direction: column;
  gap: 12px;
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
