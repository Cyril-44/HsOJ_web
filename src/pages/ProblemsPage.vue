<script setup lang="ts">
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type {
  ProblemBank,
  ProblemRevision,
  ProblemSummary,
  ProblemVisibility,
} from '../features/problem/types'
import { useLocale } from '../shared/i18n/useLocale'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import {
  acceptancePercent,
  difficultyLabelKey,
} from '../features/problem/problem-meta'
import { PAGE_SIZES } from '../shared/pagination'
import { usePagination } from '../shared/composables/usePagination'
import PaginationBar from '../shared/components/PaginationBar.vue'
import TagSelectModal from '../features/problem/components/TagSelectModal.vue'

const { locale } = useLocale()
const { domainPath, profile, kind, domainId } = useDomain()
const route = useRoute()
const router = useRouter()
const problems = ref<ProblemSummary[]>([])
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = useNotificationMessage('error')
/** 筛选状态与 URL 双向同步（?search=&visibility=&banks=&tags=），
 * 从详情/编辑页返回时可完整追溯。 */
const keyword = ref(typeof route.query.search === 'string' ? route.query.search : '')
const visibility = ref<ProblemVisibility | 'all'>(
  ['public', 'unlisted', 'private', 'archived'].includes(
    String(route.query.visibility),
  )
    ? (route.query.visibility as ProblemVisibility)
    : 'all',
)
function stringList(value: unknown): string[] {
  return typeof value === 'string' && value
    ? value.split(',').filter(Boolean)
    : []
}
const selectedTags = ref<string[]>(stringList(route.query.tags))
/** 高级搜索：难度精确过滤（all = 不过滤）。 */
const VALID_DIFFICULTIES = ['unrated', 'easy', 'medium', 'hard']
const difficulty = ref(
  VALID_DIFFICULTIES.includes(String(route.query.difficulty))
    ? (route.query.difficulty as string)
    : 'all',
)
const showAdvanced = ref(false)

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

/** 归属域规范化：`0`、零 UUID 与缺省都视为根域。 */
const ZERO_UUID = '00000000-0000-0000-0000-000000000000'
function isRootDomain(id: string | undefined | null): boolean {
  return !id || id === '0' || id === ZERO_UUID
}

/**
 * 客户端兜底过滤：后端 domainId 参数（designed）未上线时，
 * 按返回值里的 domainId/isGloballyExposed 过滤出当前作用域的题目。
 * 根域视图 = 根域题目 + 其他域经 expose 映像的题目。
 */
function belongsToScope(problem: ProblemSummary): boolean {
  if (kind.value === 'global') {
    return isRootDomain(problem.domainId) || problem.isGloballyExposed === true
  }
  const wanted =
    domainId.value === '0' ? ZERO_UUID : domainId.value
  return problem.domainId === wanted
}

const filtered = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  const selected = new Set(selectedBankIds.value)
  return problems.value.filter((problem) => {
    if (!belongsToScope(problem)) return false
    if (bankFilterActive.value && !selected.has(problem.bank.id)) return false
    if (
      selectedTags.value.length > 0 &&
      !selectedTags.value.every((tag) => tags(problem).includes(tag))
    )
      return false
    if (
      difficulty.value !== 'all' &&
      (problem.difficulty ?? 'unrated') !== difficulty.value
    )
      return false
    if (
      visibility.value !== 'all' &&
      problem.currentRevision.visibility !== visibility.value
    )
      return false
    if (!text) return true
    return (
      problem.slug.toLowerCase().includes(text) ||
      problem.bank.displayName.toLowerCase().includes(text) ||
      tags(problem).some((tag) => tag.toLowerCase().includes(text)) ||
      problem.currentRevision.locales.some((item) =>
        item.title.toLowerCase().includes(text),
      )
    )
  })
})

const { page, pageCount, paged } = usePagination(
  filtered,
  PAGE_SIZES.problems,
)

/* ------------------ 筛选状态 ↔ URL（search/visibility/banks/tags） ------------------ */

function syncQueryToUrl() {
  const query: Record<string, string> = {}
  const text = keyword.value.trim()
  if (text) query.search = text
  if (visibility.value !== 'all') query.visibility = visibility.value
  // banks 三态：不出现 = 默认仅主库；all = 显式不限；否则为钉死列表。
  if (bankTouched.value)
    query.banks = selectedBankIds.value.length
      ? selectedBankIds.value.join(',')
      : 'all'
  if (selectedTags.value.length) query.tags = selectedTags.value.join(',')
  if (difficulty.value !== 'all') query.difficulty = difficulty.value
  if (route.query.page) query.page = String(route.query.page)
  const current = route.query
  const same =
    (current.search ?? '') === (query.search ?? '') &&
    (current.visibility ?? '') === (query.visibility ?? '') &&
    (current.banks ?? '') === (query.banks ?? '') &&
    (current.tags ?? '') === (query.tags ?? '')
  if (same) return
  void router.replace({ query })
}


/** 任一筛选变化（深层）都会改变签名字符串。 */
const filterSignature = computed(() =>
  JSON.stringify([
    keyword.value.trim(),
    visibility.value,
    selectedBankIds.value,
    selectedTags.value,
    difficulty.value,
  ]),
)
watch(filterSignature, syncQueryToUrl)

function localized(revision: ProblemRevision) {
  return (
    selectContent(revision.locales, locale.value)
  )
}

function tags(problem: ProblemSummary) {
  return problem.tags ?? []
}

async function loadProblems() {
  isLoading.value = true
  hasError.value = false
  errorMessage.value = ''
  try {
    const [bankResult, listResult] = await Promise.all([
      problemApi.banks(),
      // 服务端过滤（designed）+ 客户端兜底过滤双保险。
      problemApi.list({
        ...(kind.value === 'global'
          ? { domainId: '0' }
          : { domainId: domainId.value }),
        // 高级搜索参数（q/difficulty/tags）：后端支持时服务端过滤，
        // 未上线时由下方客户端过滤兜底。
        q: keyword.value.trim() || undefined,
        difficulty: difficulty.value !== 'all' ? difficulty.value : undefined,
        tags: selectedTags.value.length
          ? selectedTags.value.join(',')
          : undefined,
      }),
    ])
    banks.value = bankResult.items.filter((bank) => bank.isEnabled)
    // 默认只选主题库；无 isPrimary 标记时回退为全选（不限题库）。
    if (selectedBankIds.value.length === 0 && !bankTouched.value) {
      const primary = banks.value.filter((bank) => bank.isPrimary).map((bank) => bank.id)
      selectedBankIds.value =
        primary.length > 0 ? primary : banks.value.map((bank) => bank.id)
    }
    problems.value = listResult.items
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

/** 标签候选：从当前列表聚合（含出现次数），保证候选都真实可筛。 */
const tagCandidates = computed(() => {
  const counts = new Map<string, number>()
  for (const problem of problems.value) {
    for (const tag of tags(problem)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  for (const tag of selectedTags.value) {
    if (!counts.has(tag)) counts.set(tag, 0)
  }
  return [...counts.entries()].map(([name, count]) => ({ name, count }))
})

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

onMounted(loadProblems)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{
            kind === 'global'
              ? $t('problem.title')
              : kind === 'personal'
                ? $t('domain.personal')
                : `${$t('domain.team')} · ${profile?.name ?? ''}`
          }}
        </p>
        <h1>{{ $t('problem.list') }}</h1>
      </div>
      <RouterLink
        class="primary"
        :to="domainPath('/problems/new')"
      >
        {{ $t('common.create') }}
      </RouterLink>
    </div>

    <form
      class="filter-bar card"
      @submit.prevent
    >
      <label>
        {{ $t('common.search') }}
        <input
          v-model="keyword"
          type="search"
          :placeholder="$t('problem.searchPlaceholder')"
        >
      </label>
      <label>
        {{ $t('problem.visibility') }}
        <select v-model="visibility">
          <option value="all">{{ $t('problem.all') }}</option>
          <option value="public">public</option>
          <option value="unlisted">unlisted</option>
          <option value="private">private</option>
          <option value="archived">archived</option>
        </select>
      </label>
      <div class="bank-filter">
        <span class="bank-filter-label">{{ $t('problem.tags') }}</span>
        <div class="bank-chips">
          <button
            type="button"
            class="bank-chip"
            :class="{ active: selectedTags.length === 0 }"
            @click="selectedTags = []"
          >
            {{ $t('problem.all') }}
          </button>
          <label
            v-for="tag in selectedTags"
            :key="tag"
            class="bank-chip active"
          >
            {{ tag }}
            <span
              class="tag-chip-remove"
              role="button"
              tabindex="0"
              :aria-label="$t('problem.removeTag', { name: tag })"
              @click.prevent="removeTag(tag)"
              @keydown.enter.prevent="removeTag(tag)"
            >×</span>
          </label>
          <button
            type="button"
            class="bank-chip"
            @click="openTagModal"
          >
            ＋ {{ $t('problem.selectTags') }}
          </button>
        </div>
      </div>
      <div class="bank-filter">
        <span class="bank-filter-label">{{ $t('problem.bankFilter') }}</span>
        <div class="bank-chips">
          <button
            type="button"
            class="bank-chip"
            :class="{ active: !bankFilterActive }"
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
            >
            {{ bank.displayName }}
            <span
              v-if="bank.isPrimary"
              class="bank-chip-primary"
            >{{ $t('problem.primaryBank') }}</span>
          </label>
        </div>
      </div>
      <button
        class="secondary"
        type="button"
        :class="{ 'advanced-toggle-open': showAdvanced }"
        @click="showAdvanced = !showAdvanced"
      >
        {{ $t('problem.advancedSearch') }}
      </button>
      <button
        class="secondary"
        type="button"
        @click="loadProblems"
      >
        {{ $t('common.retry') }}
      </button>
      <div
        v-if="showAdvanced"
        class="advanced-panel"
      >
        <label>
          {{ $t('problem.difficulty') }}
          <select v-model="difficulty">
            <option value="all">{{ $t('problem.all') }}</option>
            <option
              v-for="value in VALID_DIFFICULTIES"
              :key="value"
              :value="value"
            >
              {{ $t(`problem.difficultyValue.${value}`) }}
            </option>
          </select>
        </label>
        <p class="muted advanced-hint">
          {{ $t('problem.advancedHint') }}
        </p>
      </div>
    </form>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="hasError"
      class="card status-card"
    >
      <button
        class="primary"
        type="button"
        @click="loadProblems"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <div
      v-else-if="filtered.length === 0"
      class="card status-card"
    >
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
          <span class="problem-stat-col">{{ $t('problem.stats.submissions') }}</span>
          <span class="problem-stat-col">{{ $t('problem.stats.acceptanceRate') }}</span>
        </div>
        <RouterLink
          v-for="problem in paged"
          :key="problem.id"
          class="problem-list-row"
          :to="domainPath(`/problems/${problem.slug}`)"
        >
          <span
            class="problem-status-col problem-status"
            :class="problem.myStatus ? `problem-status--${problem.myStatus}` : ''"
            :title="problem.myStatus ? $t(`problem.myStatus.${problem.myStatus}`) : undefined"
          >
            <template v-if="problem.myStatus === 'solved'">✓</template>
            <template v-else-if="problem.myStatus === 'attempted'">✗</template>
          </span>
          <span class="mono">{{ problem.slug }}</span>
          <span class="problem-name">
            <span
              v-if="problem.isGloballyExposed"
              :title="$t('problem.isGloballyExposed')"
            >🌐</span>
            {{ localized(problem.currentRevision)?.title ?? problem.slug }}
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
            <span
              v-if="tags(problem).length === 0"
              class="muted"
            >—</span>
          </span>
          <span class="problem-stat-col">
            {{ problem.difficulty ? $t(difficultyLabelKey(problem.difficulty)) : '—' }}
          </span>
          <span class="problem-stat-col">
            {{ problem.stats?.submissionCount ?? '—' }}
          </span>
          <span class="problem-stat-col">{{ acceptancePercent(problem.stats) }}</span>
        </RouterLink>
      </div>
      <PaginationBar
        v-model:page="page"
        :pages="pageCount"
        :total="filtered.length"
      />
    </template>

    <TagSelectModal
      ref="tagModal"
      :candidates="tagCandidates"
      :selected="selectedTags"
      @apply="applyTagSelection"
    />
  </section>
</template>

<style scoped>
/* 题库多选筛选：chips 横排，覆盖全局 label 的纵向网格样式 */
.bank-filter {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.bank-filter-label {
  color: var(--muted);
  font-size: 0.86rem;
  font-weight: 650;
}
.bank-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.bank-chip {
  display: inline-flex !important;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: inherit;
  font: inherit;
  font-size: 0.84rem;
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
  margin: 0;
  accent-color: var(--primary);
}
.advanced-toggle-open {
  border-color: var(--primary);
  color: var(--primary);
}
.advanced-panel {
  display: flex;
  align-items: end;
  gap: 16px;
  grid-column: 1 / -1;
  padding: 10px 12px;
  border: 1px dashed var(--border);
  border-radius: 8px;
  background: var(--surface-muted);
}
.advanced-panel label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 160px;
}
.advanced-hint {
  font-size: 0.8rem;
}
.tag-chip-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 3px;
  margin-left: 2px;
  border-radius: 999px;
  font-size: 0.9rem;
  line-height: 1;
  cursor: pointer;
}
.tag-chip-remove:hover {
  background: color-mix(in srgb, currentColor 16%, transparent);
}
.bank-chip-primary {
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary) 16%, transparent);
  font-size: 0.72rem;
  font-weight: 700;
}
</style>
