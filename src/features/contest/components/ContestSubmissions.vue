<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { contestApi } from '../api'
import type { SubmissionView } from '../../submission/types'
import SubmissionTable from '../../submission/components/SubmissionTable.vue'
import PaginationBar from '../../../shared/components/PaginationBar.vue'
import { useServerPagination } from '../../../shared/composables/useServerPagination'
import { useDebouncedSearch } from '../../../shared/composables/useDebouncedSearch'

const props = defineProps<{
  contestId: string
  problemLinks?: Record<string, string>
}>()
const keyword = ref(''),
  user = ref('')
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
  display: flex;
  gap: 8px;
  margin-bottom: 18px;
}
.records-search input {
  min-width: 0;
  flex: 1;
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
