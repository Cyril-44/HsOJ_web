<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { http, unwrapResponse, getApiErrorMessage } from '../shared/api/http'
import { useUserNames } from '../shared/user-names/useUserNames'
import PaginationBar from '../shared/components/PaginationBar.vue'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import type { Locale } from '../shared/i18n/types'

/**
 * 管理后台 · 翻译队列（/admin/translate）：3s 轮询实时展示翻译任务——
 * 排队（含队列位置）/执行中/完成/失败，源分支 → 目标语言、发起人、
 * 错误信息与耗时。最多 3 并发；普通用户 1 小时 3 题（管理员不限）。
 */
type TranslateTaskView = {
  id: string
  problemSlug: string
  sourceBranch?: string
  targetLocale: Locale
  actor: string
  status: 'pending' | 'running' | 'done' | 'failed'
  error?: string
  createdAt: string
  finishedAt?: string | null
  queuePosition?: number
}

const { t } = useI18n()
const auth = useAuthStore()
const { resolve: resolveUserName } = useUserNames()

const tasks = ref<TranslateTaskView[]>([])
const acting = ref('')
const concurrency = ref(0)
const concurrencyDraft = ref<number | ''>('')
const concurrencySaved = ref(false)

async function loadConcurrency() {
  try {
    const result = await unwrapResponse<{ concurrency: number }>(
      http.get('/admin/translate/concurrency'),
    )
    concurrency.value = result.concurrency
    concurrencyDraft.value = result.concurrency
  } catch {
    // 队列快照仍可用；并发数留空。
  }
}

async function saveConcurrency() {
  const value = Number(concurrencyDraft.value)
  if (!Number.isInteger(value) || value < 1 || value > 16) {
    errorMessage.value = t('adminTranslate.concurrencyRange')
    return
  }
  errorMessage.value = ''
  try {
    const result = await unwrapResponse<{ concurrency: number }>(
      http.put('/admin/translate/concurrency', { concurrency: value }),
    )
    concurrency.value = result.concurrency
    concurrencyDraft.value = result.concurrency
    concurrencySaved.value = true
    setTimeout(() => (concurrencySaved.value = false), 2000)
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  }
}
const isLoading = ref(true)
const errorMessage = ref('')
/** 只看进行中（排队 + 执行中）。 */
const activeOnly = ref(false)
let timer = 0
let generation = 0

const page = ref(1)
const total = ref(0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / 50)))
const pendingCount = ref(0)
const runningCount = ref(0)
function go(target: number) { page.value = target; void load() }
watch(activeOnly, () => go(1))

async function cancelTask(task: TranslateTaskView) {
  acting.value = task.id
  errorMessage.value = ''
  try {
    await unwrapResponse<TranslateTaskView>(
      http.post(`/admin/translate/tasks/${task.id}/cancel`),
    )
    await load()
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    acting.value = ''
  }
}

async function retryTask(task: TranslateTaskView) {
  acting.value = task.id
  errorMessage.value = ''
  try {
    await unwrapResponse<TranslateTaskView>(
      http.post(`/admin/translate/tasks/${task.id}/retry`),
    )
    await load()
  } catch (error) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    acting.value = ''
  }
}

async function load() {
  const run = ++generation
  try {
    const result = await unwrapResponse<{ items: TranslateTaskView[]; total: number; pending: number; running: number }>(
      http.get('/admin/translate/tasks', { params: { page: page.value, pageSize: 50, activeOnly: activeOnly.value } }),
    )
    if (run !== generation) return
    tasks.value = result.items
    total.value = result.total
    pendingCount.value = result.pending
    runningCount.value = result.running
    errorMessage.value = ''
  } catch (error) {
    if (run === generation) errorMessage.value = String(error)
  } finally {
    if (run === generation) isLoading.value = false
  }
}

function languageLabel(code: string): string {
  return code === 'zh-CN' ? t('locale.zhCN') : t('locale.enUS')
}

function statusLabel(task: TranslateTaskView): string {
  switch (task.status) {
    case 'pending':
      return task.queuePosition ? t('adminTranslate.queuedAt', { n: task.queuePosition }) : t('adminTranslate.pending')
    case 'running':
      return t('adminTranslate.running')
    case 'done':
      return t('adminTranslate.done')
    default:
      return t('adminTranslate.failed')
  }
}

function statusClass(status: TranslateTaskView['status']): string {
  return `translate-status translate-status--${status}`
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

/** 任务耗时（执行中 = 至今）。 */
function duration(task: TranslateTaskView): string {
  const end = task.finishedAt ? new Date(task.finishedAt).getTime() : Date.now()
  const seconds = Math.max(0, Math.round((end - new Date(task.createdAt).getTime()) / 1000))
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m${seconds % 60}s`
}

onMounted(() => {
  void load()
  void loadConcurrency()
  timer = window.setInterval(() => void load(), 3000)
})
onBeforeUnmount(() => window.clearInterval(timer))
void auth
</script>

<template>
  <section class="page">
    <AdminTabs />
    <div class="page-heading">
      <div>
        <h1>{{ $t('adminTranslate.title') }}</h1>
        <p class="muted">
          {{ $t('adminTranslate.summary', { running: runningCount, pending: pendingCount }) }}
        </p>
      </div>
      <label class="translate-filter">
        <input
          v-model="activeOnly"
          type="checkbox"
        >
        {{ $t('adminTranslate.activeOnly') }}
      </label>
      <label
        class="translate-filter"
        :title="$t('adminTranslate.concurrencyTitle')"
      >
        {{ $t('adminTranslate.concurrency') }}
        <input
          v-model="concurrencyDraft"
          type="number"
          min="1"
          max="16"
          step="1"
          style="width: 64px"
        >
        <button
          type="button"
          class="secondary"
          :disabled="acting !== ''"
          @click="saveConcurrency"
        >
          {{ concurrencySaved ? '✓' : $t('common.save') }}
        </button>
      </label>
    </div>

    <p
      v-if="errorMessage"
      class="error"
    >
      {{ errorMessage }}
    </p>
    <p
      v-else-if="!isLoading && tasks.length === 0"
      class="muted"
    >
      {{ $t('adminTranslate.empty') }}
    </p>

    <div
      v-else
      class="card"
    >
      <table class="translate-table">
        <thead>
          <tr>
            <th>{{ $t('adminTranslate.colStatus') }}</th>
            <th>{{ $t('adminTranslate.colProblem') }}</th>
            <th>{{ $t('adminTranslate.colDirection') }}</th>
            <th>{{ $t('adminTranslate.colActor') }}</th>
            <th>{{ $t('adminTranslate.colCreatedAt') }}</th>
            <th>{{ $t('adminTranslate.colDuration') }}</th>
            <th>{{ $t('adminTranslate.colError') }}</th>
            <th>{{ $t('common.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="task in tasks"
            :key="task.id"
          >
            <td>
              <span :class="statusClass(task.status)">{{ statusLabel(task) }}</span>
            </td>
            <td>
              <RouterLink :to="`/problems/${task.problemSlug}`">
                {{ task.problemSlug }}
              </RouterLink>
            </td>
            <td class="mono">
              {{ task.sourceBranch || '—' }} → {{ languageLabel(task.targetLocale) }}
            </td>
            <td>{{ resolveUserName(task.actor) || task.actor.slice(0, 8) }}</td>
            <td>{{ formatTime(task.createdAt) }}</td>
            <td>{{ duration(task) }}</td>
            <td
              class="translate-error"
              :title="task.error"
            >
              {{ task.error ? task.error.slice(0, 120) : '—' }}
            </td>
            <td class="translate-actions">
              <button
                v-if="task.status === 'pending' || task.status === 'running'"
                type="button"
                class="secondary translate-action-btn"
                :disabled="acting === task.id"
                @click="cancelTask(task)"
              >
                {{ $t('adminTranslate.stop') }}
              </button>
              <button
                v-if="task.status === 'failed' || task.status === 'done'"
                type="button"
                class="secondary translate-action-btn"
                :disabled="acting === task.id"
                @click="retryTask(task)"
              >
                {{ $t('adminTranslate.retry') }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
      <PaginationBar
        :page="page"
        :pages="pageCount"
        :total="total"
        @update:page="go"
      />
    </div>
  </section>
</template>

<style scoped>
.translate-filter {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  white-space: nowrap;
}
.translate-table {
  width: 100%;
  font-size: 13px;
  border-collapse: collapse;
}
.translate-table th,
.translate-table td {
  padding: 6px 10px;
  text-align: left;
  border-bottom: 1px solid var(--border);
  vertical-align: top;
}
.translate-table th {
  font-size: 11.5px;
  opacity: 0.65;
}
.translate-status {
  display: inline-block;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.translate-status--pending {
  background: color-mix(in srgb, #f08c00 16%, transparent);
  color: #b06800;
}
.translate-status--running {
  background: color-mix(in srgb, #1971c2 16%, transparent);
  color: #1864ab;
}
.translate-status--done {
  background: color-mix(in srgb, #2f9e44 16%, transparent);
  color: #2b8a3e;
}
.translate-status--failed {
  background: color-mix(in srgb, #e03131 14%, transparent);
  color: #c92a2a;
}
.translate-actions {
  white-space: nowrap;
}
.translate-action-btn {
  padding: 2px 10px;
  font-size: 12px;
}
.translate-error {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #c92a2a;
}
</style>
