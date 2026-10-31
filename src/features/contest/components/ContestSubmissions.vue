<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { contestApi } from '../api'
import type { SubmissionView } from '../../submission/types'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import PaginationBar from '../../../shared/components/PaginationBar.vue'
import { useServerPagination } from '../../../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../../../shared/composables/useDebouncedSearch'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import { formatScore } from '../../../shared/format/score'

const props = defineProps<{ contestId: string }>()
const keyword = ref(''),
  user = ref('')
const { resolve } = useUserNames()
const { page, items, total, pageCount, isLoading, hasError, load, go } =
  useServerPagination<SubmissionView>({
    kind: 'submissions',
    fetchPage: (page, pageSize) =>
      contestApi.submissions(props.contestId, {
        page,
        pageSize,
        q: keyword.value.trim() || undefined,
        user: user.value.trim() || undefined,
      }),
  })
useDebouncedSearch([keyword, user], 300, () => void load(1))
watch(
  () => props.contestId,
  () => void load(1),
)
onMounted(() => void load(1))
</script>

<template>
  <section class="contest-submissions">
    <p class="muted records-hint">
      {{ $t('contest.recordsHint') }}
    </p>
    <form
      class="records-search"
      @submit.prevent="load(1)"
    >
      <input
        v-model="keyword"
        type="search"
        :aria-label="$t('common.search')"
        :placeholder="$t('submission.searchPlaceholder')"
      >
      <input
        v-model="user"
        type="search"
        :aria-label="$t('submission.userSearch')"
        :placeholder="$t('submission.userSearchPlaceholder')"
      >
      <button
        class="primary"
        type="submit"
      >
        {{ $t('common.search') }}
      </button>
    </form>
    <p
      v-if="isLoading"
      role="status"
    >
      {{ $t('common.loading') }}
    </p>
    <button
      v-else-if="hasError"
      class="secondary"
      @click="load(page)"
    >
      {{ $t('common.retry') }}
    </button>
    <div
      v-else
      class="records-table"
    >
      <table>
        <thead>
          <tr>
            <th>ID</th>
            <th>{{ $t('contest.problemLabel') }}</th>
            <th>{{ $t('scoreboard.participant') }}</th>
            <th>{{ $t('problemSubmit.language') }}</th>
            <th>{{ $t('scoreboard.totalScore') }}</th>
            <th>{{ $t('contest.runtime') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in items"
            :key="item.id"
          >
            <td>
              <RouterLink
                :to="`/submissions/${item.id}`"
                class="mono"
              >
                {{
                  item.id.slice(0, 8)
                }}
              </RouterLink>
            </td>
            <td>{{ item.problemSlug }}</td>
            <td>{{ resolve(item.userId) }}</td>
            <td>{{ item.language }}</td>
            <template v-if="item.resultVisibility === 'compile_only'">
              <td>
                {{
                  $t(
                    `contest.compilation.${item.currentRevision.compilationStatus || 'pending'}`,
                  )
                }}
              </td>
              <td>—</td>
            </template>
            <template v-else>
              <td>
                <VerdictBadge
                  :status="item.currentRevision.status"
                  :verdict="item.currentRevision.verdict"
                  :verdict-code="item.currentRevision.verdictCode"
                />
                <span>{{ formatScore(item.currentRevision.score) }}</span>
              </td>
              <td>{{ item.currentRevision.totalTimeMs }} ms</td>
            </template>
          </tr>
          <tr v-if="!items.length">
            <td
              colspan="6"
              class="muted"
            >
              {{ $t('common.empty') }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <PaginationBar
      :page="page"
      :pages="pageCount"
      :total="total"
      @update:page="go"
    />
  </section>
</template>

<style scoped>
.records-hint {
  margin-top: 0;
  font-size: 13px;
}
.records-search {
  display: flex;
  gap: 8px;
  margin-bottom: 18px;
}
.records-search input {
  min-width: 0;
  flex: 1;
}
.records-table {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
th,
td {
  padding: 12px 10px;
  text-align: left;
  border-bottom: 1px solid var(--border);
  white-space: nowrap;
}
th {
  color: var(--muted);
  font-weight: 500;
}
@media (max-width: 640px) {
  .records-search {
    flex-wrap: wrap;
  }
  .records-search input {
    flex-basis: 35%;
  }
}
</style>
