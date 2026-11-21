<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { getApiErrorMessage } from '../shared/api/http'
import { problemSetApi } from '../features/problem-set/api'
import type { ProblemSetMetadata } from '../features/problem-set/types'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useDebouncedSearch } from '../shared/composables/useDebouncedSearch'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'

const { isTeamWorkspace, teamId, workspacePath, membership } = useWorkspace()
const route = useRoute()
const router = useRouter()
const inPersonalCenter = computed(
  () => route.meta.ownOnly === true || route.path.startsWith('/user/mine/'),
)
const canCreate = computed(
  () =>
    inPersonalCenter.value ||
    (isTeamWorkspace.value &&
      membership.value !== undefined &&
      membership.value.role !== 'guest'),
)
function problemSetPath(id?: string) {
  const path = `/problem-sets${id ? `/${id}` : ''}`
  if (isTeamWorkspace.value) return workspacePath(path)
  return inPersonalCenter.value ? `/user/mine${path}` : path
}
const items = ref<ProblemSetMetadata[]>([])
const page = ref(1)
const query = ref('')
const settledQuery = ref('')
const total = ref(0)
const loading = ref(false)
const error = ref('')
const creating = ref(false)
const name = ref('')
const description = ref('')
const isPublic = ref(false)
const saving = ref(false)
const pageSize = 20
let listGeneration = 0
async function load(target = page.value) {
  const generation = ++listGeneration
  const requestedTeamId = teamId.value
  loading.value = true
  error.value = ''
  try {
    const result = await problemSetApi.list({
      ...(isTeamWorkspace.value && requestedTeamId ? { teamId: requestedTeamId } : {}),
      ...(!isTeamWorkspace.value
        ? { scope: inPersonalCenter.value ? 'mine' : 'public' }
        : {}),
      page: target,
      ...(settledQuery.value ? { q: settledQuery.value } : {}),
      pageSize,
    })
    if (generation !== listGeneration || requestedTeamId !== teamId.value)
      return
    items.value = result.items
    total.value = result.total
    page.value = result.page
  } catch (e) {
    if (generation === listGeneration) error.value = getApiErrorMessage(e)
  } finally {
    if (generation === listGeneration) loading.value = false
  }
}
async function create() {
  if (!name.value.trim() || !canCreate.value) return
  saving.value = true
  error.value = ''
  try {
    const set = await problemSetApi.create({
      name: name.value.trim(),
      description: description.value.trim(),
      isPublic: isPublic.value,
      ...(isTeamWorkspace.value && teamId.value ? { teamId: teamId.value } : {}),
    })
    await router.push(problemSetPath(set.id))
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    saving.value = false
  }
}
watch([isTeamWorkspace, teamId, inPersonalCenter], () => void load(1), {
  immediate: true,
})
const searchDebounce = useDebouncedSearch(query, 300, () => {
  settledQuery.value = query.value.trim()
  if (page.value !== 1) page.value = 1
  void load(1)
})
function searchNow() {
  searchDebounce.cancel()
  settledQuery.value = query.value.trim()
  void load(1)
}
</script>

<template>
  <section class="page problem-sets-page">
    <div class="page-heading">
      <h1 v-if="!inPersonalCenter && !isTeamWorkspace">
        {{ $t('problemSet.title') }}
      </h1>
      <h1 v-else class="sr-only">{{ $t('problemSet.title') }}</h1>
      <button
        v-if="!creating && canCreate"
        class="primary"
        @click="creating = true"
      >
        {{ $t('problemSet.create') }}
      </button>
    </div>
    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded class="set-search" @submit="searchNow">
          <template #above>
            <p
              v-if="isTeamWorkspace || inPersonalCenter"
              class="muted set-scope"
            >
              {{
                isTeamWorkspace
                  ? $t('problemSet.teamScope')
                  : $t('problemSet.personalScope')
              }}
            </p>
          </template>
          <template #search>
            <input
              v-model="query"
              type="search"
              :aria-label="$t('problemSet.search')"
              :placeholder="$t('problemSet.searchPlaceholder')"
            />
            <button class="primary" type="submit">
              {{ $t('common.search') }}
            </button>
          </template>
        </SearchPanel>
      </template>
      <form
        v-if="creating"
        class="card set-form"
        @submit.prevent="create"
      >
        <label>
          {{ $t('problemSet.name') }}
          <input v-model="name" required>
        </label>
        <label>
          {{ $t('problemSet.description') }}
          <textarea v-model="description" rows="3" />
        </label>
        <label class="check">
          <input v-model="isPublic" type="checkbox">
          {{ $t('problemSet.public') }}
        </label>
        <div class="actions">
          <button
            type="button"
            class="secondary"
            @click="creating = false"
          >
            {{ $t('common.cancel') }}
          </button>
          <button class="primary" :disabled="saving || !name.trim()">
            {{ saving ? $t('common.loading') : $t('problemSet.create') }}
          </button>
        </div>
      </form>
      <p
        v-if="error"
        class="error-text"
        role="alert"
      >
        {{ error }}
        <button
          class="secondary"
          @click="load()"
        >
          {{ $t('common.retry') }}
        </button>
      </p>
      <div
        v-if="loading"
        class="card status-card"
      >
        {{ $t('common.loading') }}
      </div>
      <div
        v-else-if="!items.length"
        class="card status-card"
      >
        {{ $t('problemSet.empty') }}
      </div>
      <div
        v-else
        class="set-grid"
      >
        <RouterLink
          v-for="set in items"
          :key="set.id"
          class="card set-card"
          :to="problemSetPath(set.id)"
        >
          <div class="set-card-title">
            <strong>{{ set.name }}</strong><span class="visibility">{{
              set.isPublic ? $t('problemSet.public') : $t('problemSet.private')
            }}</span>
          </div>
          <p>{{ set.description || $t('problemSet.noDescription') }}</p>
          <small>{{
            set.teamName ||
              (isTeamWorkspace
                ? $t('problemSet.teamOwned')
                : $t('problemSet.personalOwned'))
          }}
            · v{{ set.version }}</small>
        </RouterLink>
      </div>
      <PaginationBar
        v-if="total > pageSize"
        :page="page"
        :pages="Math.ceil(total / pageSize)"
        :total="total"
        @update:page="load"
      />
    </DirectoryPanel>
  </section>
</template>
<style scoped>
.problem-sets-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.set-search {
  width: 100%;
}
.set-scope {
  margin: 0;
}
.set-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}
.set-card {
  padding: 16px;
  color: inherit;
  text-decoration: none;
}
.set-card:hover {
  border-color: #4c6ef5;
}
.set-card-title {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.set-card p {
  opacity: 0.75;
  min-height: 2em;
}
.set-card small,
.visibility {
  font-size: 12px;
  opacity: 0.65;
}
.set-form {
  display: grid;
  gap: 12px;
  padding: 16px;
}
.set-form label {
  display: grid;
  gap: 6px;
}
.set-form input:not([type='checkbox']),
.set-form textarea {
  width: 100%;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: inherit;
}
.set-form .check {
  display: flex;
  align-items: center;
  gap: 8px;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.error-text {
  color: var(--danger-color, #c92a2a);
}
</style>
