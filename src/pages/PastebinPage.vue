<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { pasteApi, type Paste } from '../features/social/api'
import { useServerPagination } from '../shared/composables/useServerPagination'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'
import PaginationBar from '../shared/components/PaginationBar.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
const { t } = useI18n()
const scope = ref('public'),
  query = ref('')
const error = useNotificationMessage('error')
const { items, page, pageCount, total, isLoading, hasError, load, go } =
  useServerPagination<Paste>({
    kind: 'pastes',
    fetchPage: (page) =>
      pasteApi
        .list({ scope: scope.value, q: query.value.trim() || undefined, page })
        .catch((cause) => {
          error.value = getApiErrorMessage(cause)
          throw cause
        }),
  })
onMounted(() => load(1))
</script>
<template>
  <section class="page pastebin-page">
    <div class="page-heading">
      <h1>{{ $t('nav.pastebin') }}</h1>
      <RouterLink
        class="primary"
        to="/pastebin/new"
      >
        {{ $t('social.newPaste') }}
      </RouterLink>
    </div>
    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded @submit="load(1)">
      <template #above>
        <label class="paste-scope-filter">
          <span>{{ $t('social.scope') }}</span>
          <NSelect
            v-model:value="scope"
            :aria-label="$t('social.scope')"
            :options="[
              { value: 'public', label: t('social.public') },
              { value: 'mine', label: t('social.mine') },
            ]"
            @update:value="load(1)"
          />
        </label>
      </template>
      <template #search>
        <input
          v-model="query"
          type="search"
          :placeholder="$t('common.search')"
          :aria-label="$t('common.search')"
        >
        <button class="primary" type="submit">
          {{ $t('common.search') }}
        </button>
      </template>
    </SearchPanel>
      </template>
    <div
      v-if="isLoading"
      class="card"
      role="status"
    >
      {{ $t('common.loading') }}
    </div>
    <button
      v-else-if="hasError"
      @click="load(page)"
    >
      {{ $t('common.retry') }}
    </button>
    <div
      v-else
      class="card paste-list"
    >
      <RouterLink
        v-for="item in items"
        :key="item.id"
        class="paste-row"
        :to="`/pastebin/${item.id}`"
      >
        <strong>{{ item.body.split('\n')[0] }}</strong><span>#{{ item.version }} ·
          {{ item.isPublic ? $t('social.public') : $t('social.private') }}</span><time>{{ new Date(item.updatedAt).toLocaleString() }}</time>
      </RouterLink>
      <p v-if="!items.length">
        {{ $t('common.empty') }}
      </p>
      <PaginationBar
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="go"
      />
    </div>
      </DirectoryPanel>
  </section>
</template>
<style scoped>
.paste-scope-filter :deep(.n-select) {
  width: 180px;
}
.paste-scope-filter {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.paste-list {
  padding: 0;
}
.paste-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px 18px;
  padding: 14px 18px;
  border-bottom: 1px solid var(--border);
  text-decoration: none;
}
.paste-row strong {
  overflow-wrap: anywhere;
}
.paste-row time {
  grid-column: 1/-1;
  font-size: 12px;
  color: var(--muted);
}
.paste-row span {
  font-size: 12px;
}
@media (max-width: 600px) {
  .paste-scope-filter,
  .paste-scope-filter :deep(.n-select) {
    width: 100%;
  }
  .paste-row {
    grid-template-columns: 1fr;
  }
}
</style>
