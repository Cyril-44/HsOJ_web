<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { contestApi } from '../api'
import type { SubmissionView } from '../../submission/types'
import SubmissionTable from '../../submission/components/SubmissionTable.vue'
import PaginationBar from '../../../shared/components/PaginationBar.vue'
import { useServerPagination } from '../../../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../../../shared/composables/useDebouncedSearch'
import SearchPanel from '../../../shared/components/SearchPanel.vue'

const props = defineProps<{
  contestId: string
  virtualId?: string
  problemLinks?: Record<string, string>
}>()
const route = useRoute()
const router = useRouter()
const keyword = ref(''),
  user = ref('')
const { page, items, total, pageCount, isLoading, hasError, load, go } =
  useServerPagination<SubmissionView>({
    kind: 'submissions',
    urlSync: { route, router },
    fetchPage: (page, pageSize) =>
      props.virtualId
        ? contestApi.virtualSubmissions(props.contestId, props.virtualId, {
            page,
            pageSize,
            q: keyword.value.trim() || undefined,
            user: user.value.trim() || undefined,
          })
        : contestApi.submissions(props.contestId, {
            page,
            pageSize,
            q: keyword.value.trim() || undefined,
            user: user.value.trim() || undefined,
          }),
  })
const pendingSearch = useDebouncedSearch([keyword, user], 300, () => void load(1))
function search() {
  pendingSearch.cancel()
  void load(1)
}
watch(
  () => [props.contestId, props.virtualId] as const,
  search,
)
onMounted(() => void load())
</script>

<template>
  <section class="contest-submissions">
    <SearchPanel class="records-search" @submit="search">
      <template #search>
        <input
          v-model="keyword"
          type="search"
          :aria-label="$t('common.search')"
          :placeholder="$t('submission.searchPlaceholder')"
        >
        <button class="primary" type="submit">
          {{ $t('common.search') }}
        </button>
      </template>
      <template #below>
        <label>
          <span>{{ $t('submission.userSearch') }}</span>
          <input
            v-model="user"
            type="search"
            :aria-label="$t('submission.userSearch')"
            :placeholder="$t('submission.userSearchPlaceholder')"
          >
        </label>
      </template>
    </SearchPanel>
    <template v-if="isLoading" />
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
      <SubmissionTable
        :items="items"
        :problem-links="problemLinks"
      />
      <p
        v-if="!items.length"
        class="muted"
      >
        {{ $t('common.empty') }}
      </p>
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
.records-search {
  margin-bottom: 18px;
}
</style>
