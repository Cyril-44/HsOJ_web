<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { submissionApi } from '../features/submission/api'
import type {
  SubmissionRevision,
  SubmissionView,
} from '../features/submission/types'
import { apiBaseUrl, getApiErrorMessage } from '../shared/api/http'
import ReasonAction from '../shared/components/ReasonAction.vue'

const route = useRoute()
const { t } = useI18n()
const auth = useAuthStore()
const submissionId = computed(() => String(route.params.id ?? ''))
const submission = ref<SubmissionView | null>(null)
const view = ref<'cases' | 'source' | 'revisions'>('cases')
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')
const eventMessage = ref('')
const isacting = ref(false)
let eventController: AbortController | null = null
let pollTimer = 0

const revision = computed(() => submission.value?.currentRevision)
const isRunning = computed(() =>
  ['queued', 'running'].includes(revision.value?.status ?? ''),
)

async function loadSubmission() {
  try {
    submission.value = await submissionApi.detail(submissionId.value)
    hasError.value = false
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(error, '提交不存在或暂无权限')
  } finally {
    isLoading.value = false
  }
}

async function refreshResult() {
  if (!submission.value) return
  try {
    const result = await submissionApi.result(submissionId.value)
    submission.value.currentRevision = result
  } catch {
    // The detail endpoint remains authoritative when a transient result read fails.
  }
}

function automaticRejudgeReason() {
  return t('submission.reasons.rejudge')
}

async function rejudge(reason: string) {
  isacting.value = true
  actionMessage.value = ''
  try {
    submission.value = await submissionApi.rejudge(
      submissionId.value,
      reason.trim() || automaticRejudgeReason(),
    )
    actionMessage.value = '已创建新的重测修订'
  } catch (error: unknown) {
    actionMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

function actorLabel(actorId: string | undefined) {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return `${actorId.slice(0, 8)}…`
}

function applyEventPayload(payload: string) {
  try {
    const value = JSON.parse(payload) as Partial<SubmissionView> & {
      data?: Partial<SubmissionView>
    }
    const snapshot = value.data ?? value
    if (snapshot.currentRevision) {
      submission.value = {
        ...(submission.value as SubmissionView),
        ...snapshot,
      } as SubmissionView
    }
    eventMessage.value = new Date().toLocaleTimeString()
  } catch {
    eventMessage.value = new Date().toLocaleTimeString()
  }
}

async function subscribeEvents() {
  eventController = new AbortController()
  try {
    const response = await fetch(
      `${apiBaseUrl}/submissions/${submissionId.value}/events`,
      {
        headers: {
          Accept: 'text/event-stream',
          Authorization: `Bearer ${localStorage.getItem('oj.accessToken') ?? ''}`,
        },
        credentials: 'include',
        signal: eventController.signal,
      },
    )
    if (!response.ok || !response.body)
      throw new Error(`SSE ${response.status}`)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const events = buffer.split(/\n\n/)
      buffer = events.pop() ?? ''
      for (const eventText of events) {
        const data = eventText
          .split(/\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n')
        if (data) applyEventPayload(data)
      }
    }
  } catch (error) {
    if (
      (error as DOMException).name !== 'AbortEvent' &&
      (error as DOMException).name !== 'AbortError'
    ) {
      eventMessage.value = '实时更新连接中断，将使用轮询兜底'
    }
  }
}

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

function verdictClass(item: SubmissionRevision) {
  return item.verdict || item.status
}

onMounted(async () => {
  await loadSubmission()
  void subscribeEvents()
  pollTimer = window.setInterval(() => {
    if (isRunning.value) void refreshResult()
  }, 5000)
})
onUnmounted(() => {
  eventController?.abort()
  window.clearInterval(pollTimer)
})
</script>

<template>
  <section class="page submission-detail">
    <RouterLink
      class="back-link"
      to="/submissions"
    >
      ← {{ $t('nav.submissions') }}
    </RouterLink>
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
      <p class="error-message">
        {{ errorMessage }}
      </p>
      <button
        class="primary"
        type="button"
        @click="loadSubmission"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <template v-else-if="submission">
      <div class="page-heading">
        <div>
          <p class="eyebrow">
            {{ submission.id }}
          </p>
          <h1>{{ submission.problemSlug }} · {{ submission.language }}</h1>
        </div>
        <RouterLink
          class="secondary"
          :to="`/problems/${submission.problemSlug}`"
        >
          {{ $t('problem.detail') }}
        </RouterLink>
      </div>

      <div
        v-if="revision"
        class="metadata-grid card"
      >
        <div>
          <span>状态</span><strong><span
            class="status-pill"
            :data-status="revision.status"
          >{{
            revision.status
          }}</span></strong>
        </div>
        <div>
          <span>判定</span><strong>{{ revision.verdict || '—' }}</strong>
        </div>
        <div>
          <span>得分</span><strong>{{ revision.score }}</strong>
        </div>
        <div>
          <span>耗时</span><strong>{{ revision.totalTimeMs }} ms</strong>
        </div>
        <div>
          <span>内存</span><strong>{{ Math.round(revision.peakMemoryKb / 1024) }} MiB</strong>
        </div>
        <div>
          <span>提交时间</span><strong>{{ formatTime(revision.createdAt) }}</strong>
        </div>
      </div>

      <p class="muted">
        实时更新：{{ eventMessage || '连接中' }}
      </p>
      <p
        v-if="actionMessage"
        :class="
          actionMessage.includes('已创建') ? 'success-message' : 'error-message'
        "
      >
        {{ actionMessage }}
      </p>

      <div class="tabs">
        <button
          :class="{ active: view === 'cases' }"
          type="button"
          @click="view = 'cases'"
        >
          测试点
        </button>
        <button
          :class="{ active: view === 'source' }"
          type="button"
          @click="view = 'source'"
        >
          源代码
        </button>
        <button
          :class="{ active: view === 'revisions' }"
          type="button"
          @click="view = 'revisions'"
        >
          修订历史
        </button>
      </div>

      <div
        v-if="view === 'cases' && revision"
        class="card data-table"
      >
        <div class="data-row data-head case-grid">
          <span>#</span><span>状态</span><span>判定</span><span>得分</span><span>耗时</span><span>内存</span><span>检查器</span>
        </div>
        <div
          v-for="item in revision.cases"
          :key="item.caseId"
          class="data-row case-grid"
        >
          <span>{{ item.caseNo }}</span>
          <span>{{ item.status }}</span>
          <span>{{ item.verdict || '—' }}</span>
          <span>{{ item.score }}</span>
          <span>{{ item.timeMs }} ms</span>
          <span>{{ Math.round(item.memoryKb / 1024) }} MiB</span>
          <span class="table-note">{{
            item.checkerMessage || item.sandbox || '—'
          }}</span>
        </div>
      </div>

      <div
        v-else-if="view === 'source'"
        class="card"
      >
        <p
          v-if="!submission.sourceAvailable"
          class="muted"
        >
          源代码不可见（权限：{{ submission.codePermission }}）
        </p>
        <pre
          v-else
          class="mono source-view"
        >{{ submission.source }}</pre>
      </div>

      <div
        v-else
        class="card data-table"
      >
        <div class="data-row data-head submission-revision-grid">
          <span>修订</span>
          <span>触发</span>
          <span>请求者</span>
          <span>原因</span>
          <span>状态</span>
          <span>得分</span>
          <span>创建</span>
          <span>完成</span>
        </div>
        <div
          v-for="item in submission.revisions"
          :key="item.id"
          class="data-row submission-revision-grid"
        >
          <span>#{{ item.revisionNo }}</span>
          <span>{{ item.trigger }}</span>
          <span :title="item.requestedBy">
            {{ actorLabel(item.requestedBy) }}
          </span>
          <span class="table-note">{{ item.reason || '—' }}</span>
          <span>{{ verdictClass(item) }}</span>
          <span>{{ item.score }}</span>
          <span>{{ formatTime(item.createdAt) }}</span>
          <span>{{ formatTime(item.finishedAt) }}</span>
        </div>
      </div>

      <div class="card privileged-panel">
        <ReasonAction
          action-label="创建重测"
          :auto-reason="automaticRejudgeReason()"
          button-class="primary"
          :disabled="isacting"
          @run="rejudge"
        />
      </div>
    </template>
  </section>
</template>
