<script setup lang="ts">
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type {
  ProblemBank,
  ProblemRevision,
  ProblemSummary,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useWorkspace } from '../shared/domain/useWorkspace'
import {
  acceptancePercent,
  difficultyBadge,
} from '../features/problem/problem-meta'
import { useServerPagination } from '../shared/composables/useServerPagination'
import AccessSummaryBadge from '../features/problem/components/AccessSummaryBadge.vue'
import { useAuthStore } from '../features/auth/stores/auth'
import PaginationBar from '../shared/components/PaginationBar.vue'
import TagSelectModal from '../features/problem/components/TagSelectModal.vue'
import SearchPanel from '../shared/components/SearchPanel.vue'
import DirectoryPanel from '../shared/components/DirectoryPanel.vue'
import { hasSitePermission } from '../shared/domain/permission'

const { workspacePath, isTeamWorkspace, teamId, isPersonalWorkspace } = useWorkspace()
const route = useRoute()
const router = useRouter()
const errorMessage = useNotificationMessage('error')
/** 筛选状态与 URL 同步（?search=&scope=&banks=&tags=），
 * 从详情/编辑页返回时可完整追溯。 */
const keyword = ref(
  typeof route.query.search === 'string' ? route.query.search : '',
)
const auth = useAuthStore()
type ProblemScope = 'public' | 'owned' | 'shared' | 'all'
const scope = ref<ProblemScope | ''>(
  ['public', 'owned', 'shared', 'all'].includes(String(route.query.scope))
    ? (route.query.scope as ProblemScope)
    : isPersonalWorkspace.value
      ? 'owned'
      : isTeamWorkspace.value
        ? 'all'
        : '',
)
const defaultScope = computed<ProblemScope>(() =>
  isPersonalWorkspace.value
    ? 'owned'
    : isTeamWorkspace.value
      ? 'all'
      : auth.user?.role === 'admin' ||
          (auth.user?.role === 'moderator' &&
            hasSitePermission(
              auth.user?.siteAllowPermissions,
              auth.user?.siteDenyPermissions,
              'problem.manage_all',
          ))
        ? 'all'
        : 'public',
)
function stringList(value: unknown): string[] {
  return typeof value === 'string' && value
    ? value.split(',').filter(Boolean)
    : []
}
const selectedTags = ref<string[]>(stringList(route.query.tags))
/** 高级搜索：难度整数精确过滤（空 = 不过滤；0 = 未评级；越大越难）。 */
function nonNegativeInt(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : null
}
const difficulty = ref<number | null>(nonNegativeInt(route.query.difficulty))
function setDifficulty(event: Event) {
  difficulty.value = nonNegativeInt((event.target as HTMLInputElement).value)
}

/**
 * 题库多选筛选：默认只选主题库（isPrimary）；全部取消选择时视为
 * 不限题库（显示当前作用域的全部题目）。
 */
const banks = ref<ProblemBank[]>([])
/** banks 恢复：'all' = 显式不限；列表 = 钉死选择；缺省 = 默认仅主库。 */
const selectedBankIds = ref<string[]>(
  route.query.banks === 'all' ? [] : stringList(route.query.banks),
)
const bankFilterActive = computed(() => selectedBankIds.value.length > 0)
/** 用户手动动过题库选择后，重试/重载不再回填默认值；URL 带了 banks 也算。 */
const bankTouched = ref(Boolean(route.query.banks))

function clearBankFilter() {
  selectedBankIds.value = []
  bankTouched.value = true
}

/**
 * 服务端分页：每次只请求一页，全部筛选（搜索/可见性/题库/标签/难度）
 * 都由服务端处理并返回本页 + 总数。
 */
const initialPage = Math.max(1, nonNegativeInt(route.query.page) ?? 1)
const {
  page,
  total,
  items: problems,
  isLoading,
  hasError: pagerError,
  pageCount,
  load,
  go,
} = useServerPagination<ProblemSummary>({
  kind: 'problems',
  fetchPage: (target, size) =>
    problemApi.list({
      ...(isTeamWorkspace.value && teamId.value ? { teamId: teamId.value } : {}),
      q: keyword.value.trim() || undefined,
      difficulty: difficulty.value ?? undefined,
      tags: selectedTags.value.length
        ? selectedTags.value.join(',')
        : undefined,
      ...(scope.value ? { scope: scope.value } : {}),
      bankIds: selectedBankIds.value.length
        ? selectedBankIds.value.join(',')
        : undefined,
      page: target,
      pageSize: size,
    }),
})
const hasError = computed(() => pagerError.value)

/* ------------------ 筛选状态 → URL ------------------ */

function syncQueryToUrl() {
  const query: Record<string, string> = {}
  const text = keyword.value.trim()
  if (text) query.search = text
  if (scope.value) query.scope = scope.value
  // banks 三态：不出现 = 默认仅主库；all = 显式不限；否则为钉死列表。
  if (bankTouched.value)
    query.banks = selectedBankIds.value.length
      ? selectedBankIds.value.join(',')
      : 'all'
  if (selectedTags.value.length) query.tags = selectedTags.value.join(',')
  if (difficulty.value !== null) query.difficulty = String(difficulty.value)
  if (page.value > 1) query.page = String(page.value)
  const current = route.query
  const same =
    (current.search ?? '') === (query.search ?? '') &&
    (current.scope ?? '') === (query.scope ?? '') &&
    (current.banks ?? '') === (query.banks ?? '') &&
    (current.tags ?? '') === (query.tags ?? '') &&
    (current.difficulty ?? '') === (query.difficulty ?? '') &&
    (current.page ?? '') === (query.page ?? '')
  if (same) return
  void router.replace({ query })
}

/** 任一筛选变化（深层）都会改变签名字符串。 */
const filterSignature = computed(() =>
  JSON.stringify([
    keyword.value.trim(),
    scope.value,
    selectedBankIds.value,
    selectedTags.value,
    difficulty.value ?? 'all',
  ]),
)
watch(filterSignature, syncQueryToUrl)
/**
 * 筛选变化 → 回第 1 页并服务端重查（搜索输入做 300ms 防抖）。
 * 挂载期的程序化回填（题库默认值）不算用户筛选：onMounted 已按回填后
 * 的筛选加载首页，跳过第一轮，避免晚到的防抖重查把刚翻的页打回去。
 */
let primingFilters = true
let reloadTimer = 0
watch(filterSignature, () => {
  if (primingFilters) return
  window.clearTimeout(reloadTimer)
  reloadTimer = window.setTimeout(() => void load(1), 300)
}, { flush: 'sync' })
function search() {
  window.clearTimeout(reloadTimer)
  void load(1)
}
onBeforeUnmount(() => window.clearTimeout(reloadTimer))
/** 翻页同步 ?page=。 */
watch(page, (value) => {
  const query = { ...route.query }
  if (value > 1) query.page = String(value)
  else delete query.page
  if (String(query.page ?? '') !== String(route.query.page ?? ''))
    void router.replace({ query })
})

function localized(revision: ProblemRevision) {
  return selectContent(revision.branches, '')
}

function tags(problem: ProblemSummary) {
  return problem.tags ?? []
}

/** 题库目录（供筛选条）；题目列表由服务端分页拉取。 */
async function loadBanks() {
  const bankResult = await problemApi.banks()
  banks.value = bankResult.items.filter((bank) => bank.isEnabled)
  // 默认只选主题库；无 isPrimary 标记时回退为全选（不限题库）。
  if (selectedBankIds.value.length === 0 && !bankTouched.value) {
    const primary = banks.value
      .filter((bank) => bank.isPrimary)
      .map((bank) => bank.id)
    selectedBankIds.value =
      primary.length > 0 ? primary : banks.value.map((bank) => bank.id)
  }
}

async function reload() {
  errorMessage.value = ''
  try {
    await loadBanks()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
    return
  }
  await load(page.value)
}

const tagModal = ref<InstanceType<typeof TagSelectModal> | null>(null)
function openTagModal() {
  tagModal.value?.show()
}
function applyTagSelection(next: string[]) {
  selectedTags.value = next
}
function removeTag(tag: string) {
  selectedTags.value = selectedTags.value.filter((item) => item !== tag)
}

onMounted(async () => {
  // The list request omits scope until the user chooses one, so it can proceed
  // while /auth/me refreshes site-only defaults after a same-tab login.
  if (auth.isAuthenticated && !auth.currentUserLoaded) {
    void auth.loadCurrentUser()
  }
  const catalog = loadBanks().catch((error: unknown) => {
    errorMessage.value = getApiErrorMessage(error)
  })
  if (!bankTouched.value) await catalog
  await load(initialPage)
  primingFilters = false
})
</script>

<template>
  <section class="page problems-page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('problem.list') }}</h1>
      </div>
      <RouterLink class="primary" :to="workspacePath('/problems/new')">
        {{ $t('common.create') }}
      </RouterLink>
    </div>

    <DirectoryPanel>
      <template #filters>
        <SearchPanel embedded class="problem-filters" @submit="search">
      <template #above>
        <div
          class="bank-filter"
          role="group"
          :aria-label="$t('problem.bankFilter')"
        >
          <span class="bank-filter-label">{{ $t('problem.bankFilter') }}</span>
          <div class="bank-chips">
            <button
              type="button"
              class="bank-chip"
              :class="{ active: !bankFilterActive }"
              :aria-pressed="!bankFilterActive"
              @click="clearBankFilter"
            >
              {{ $t('problem.all') }}
            </button>
            <label
              v-for="bank in banks"
              :key="bank.id"
              class="bank-chip"
              :class="{ active: selectedBankIds.includes(bank.id) }"
            >
              <input
                v-model="selectedBankIds"
                type="checkbox"
                :value="bank.id"
                @change="bankTouched = true"
              />
              {{ bank.displayName }}
              <span v-if="bank.isPrimary" class="bank-chip-primary">{{
                $t('problem.primaryBank')
              }}</span>
            </label>
          </div>
        </div>
      </template>
      <template #search>
        <input
          v-model="keyword"
          type="search"
          :aria-label="$t('common.search')"
          :placeholder="$t('problem.searchPlaceholder')"
        />
        <button class="primary" type="submit">
          {{ $t('common.search') }}
        </button>
      </template>
      <template #below>
        <label class="scope-filter">
          <span>{{ $t('problemScope.range') }}</span>
          <select
            :value="scope || defaultScope"
            @change="scope = ($event.target as HTMLSelectElement).value as ProblemScope"
          >
            <option
              v-for="value in ['public', 'owned', 'shared', 'all']"
              :key="value"
              :value="value"
            >
              {{ $t(`problemScope.${value}`) }}
            </option>
          </select>
        </label>
        <label class="difficulty-filter">
          <span>{{ $t('problem.difficulty') }}</span>
          <input
            :value="difficulty ?? ''"
            type="number"
            min="0"
            step="1"
            :placeholder="$t('problem.all')"
            @input="setDifficulty"
          />
        </label>
        <div
          class="bank-filter tag-filter"
          role="group"
          :aria-label="$t('problem.tags')"
        >
          <span class="bank-filter-label">{{ $t('problem.tags') }}</span>
          <div class="bank-chips">
            <button
              type="button"
              class="bank-chip"
              :class="{ active: selectedTags.length === 0 }"
              :aria-pressed="selectedTags.length === 0"
              @click="selectedTags = []"
            >
              {{ $t('problem.all') }}
            </button>
            <button
              v-for="tag in selectedTags"
              :key="tag"
              type="button"
              class="bank-chip active"
              :aria-label="$t('problem.removeTag', { name: tag })"
              @click="removeTag(tag)"
            >
              {{ tag }} <span aria-hidden="true">×</span>
            </button>
            <button type="button" class="bank-chip" @click="openTagModal">
              ＋ {{ $t('problem.selectTags') }}
            </button>
          </div>
        </div>
      </template>
    </SearchPanel>
      </template>

    <template v-if="isLoading && problems.length === 0" />
    <div v-else-if="!isLoading && hasError" class="card status-card">
      <button class="primary" type="button" @click="reload">
        {{ $t('common.retry') }}
      </button>
    </div>
    <div v-else-if="!isLoading && problems.length === 0" class="card status-card">
      {{ $t('problem.noProblems') }}
    </div>
    <template v-else>
      <div class="card problem-list-table">
        <div class="problem-list-row problem-list-head">
          <span class="problem-status-col">{{ $t('problem.state') }}</span>
          <span>{{ $t('problem.slug') }}</span>
          <span>{{ $t('problem.name') }}</span>
          <span>{{ $t('problem.tags') }}</span>
          <span class="problem-stat-col">{{ $t('problem.difficulty') }}</span>
          <span class="problem-stat-col">{{
            $t('problem.stats.submissions')
          }}</span>
          <span class="problem-stat-col">{{
            $t('problem.stats.acceptanceRate')
          }}</span>
        </div>
        <RouterLink
          v-for="problem in problems"
          :key="problem.id"
          class="problem-list-row"
          :to="workspacePath(`/problems/${problem.slug}`)"
        >
          <span
            class="problem-status-col problem-status"
            :class="
              problem.myStatus ? `problem-status--${problem.myStatus}` : ''
            "
            :title="
              problem.myStatus
                ? $t(`problem.myStatus.${problem.myStatus}`)
                : undefined
            "
          >
            <template v-if="problem.myStatus === 'solved'">✓</template>
            <template v-else-if="problem.myStatus === 'attempted'">✗</template>
          </span>
          <span class="mono">{{ problem.slug }}</span>
          <span class="problem-name">
            <span class="problem-name-text">{{
              localized(problem.currentRevision)?.title ?? problem.slug
            }}</span>
            <AccessSummaryBadge
              v-if="auth.user?.role === 'admin'"
              :summary="problem.accessSummary"
            />
          </span>
          <span class="problem-tags">
            <span
              v-for="tag in tags(problem)"
              :key="tag"
              class="problem-tag problem-tag--filter"
              role="button"
              tabindex="0"
              :title="$t('problem.filterByTag')"
              @click.stop.prevent="keyword = tag"
              @keydown.enter.prevent="keyword = tag"
            >
              {{ tag }}
            </span>
            <span v-if="tags(problem).length === 0" class="muted">—</span>
          </span>
          <span class="problem-stat-col">
            {{ difficultyBadge(problem.difficulty) || '—' }}
          </span>
          <span class="problem-stat-col">
            {{ problem.stats?.submissionCount ?? '—' }}
          </span>
          <span class="problem-stat-col">{{
            acceptancePercent(problem.stats)
          }}</span>
        </RouterLink>
      </div>
      <PaginationBar
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="go"
      />
    </template>

    <TagSelectModal
      ref="tagModal"
      :selected="selectedTags"
      @apply="applyTagSelection"
    />
      </DirectoryPanel>
  </section>
</template>

<style scoped>
.problems-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.page-heading {
  margin-bottom: 0;
}
.page-heading h1 {
  margin: 4px 0 0;
  font-size: 1.6rem;
}
.problem-list-table {
  margin-top: 0;
  padding: 0;
  border-radius: 6px;
  box-shadow: none;
}
.problem-list-row {
  padding: 10px 14px;
}
.problem-list-head {
  border-radius: 0;
}
.problem-name {
  display: flex;
  align-items: center;
  gap: 6px;
}
.problem-name-text {
  overflow: hidden;
  text-overflow: ellipsis;
}
.problem-name :deep(.access-summary) {
  flex: none;
  font-weight: 400;
}
.bank-filter-label {
  flex: none;
  color: var(--muted);
  font-size: 0.8125rem;
  font-weight: 600;
}
.scope-filter select {
  width: auto;
  min-width: 130px;
}
.difficulty-filter input {
  width: 82px;
}
.bank-filter {
  display: flex;
  align-items: baseline;
  gap: 10px;
  min-width: 0;
}
.tag-filter {
  flex: 1 1 220px;
}
.bank-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.bank-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 26px;
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: inherit;
  font: inherit;
  font-size: 0.8125rem;
  line-height: 18px;
  cursor: pointer;
  user-select: none;
}
.bank-chip:hover {
  border-color: var(--primary);
  color: var(--primary);
}
.bank-chip.active {
  border-color: var(--primary);
  background: var(--primary-soft);
  color: var(--primary);
  font-weight: 650;
}
.bank-chip:has(input:focus-visible) {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
.bank-chip input {
  flex: none;
  width: 13px;
  height: 13px;
  margin: 0;
  padding: 0;
  accent-color: var(--primary);
}
.bank-chip-primary {
  padding: 0 4px;
  border-radius: 3px;
  background: color-mix(in srgb, var(--primary) 16%, transparent);
  font-size: 0.72rem;
  font-weight: 700;
}
@media (max-width: 480px) {
  .tag-filter {
    flex-basis: 100%;
  }
}
</style>
