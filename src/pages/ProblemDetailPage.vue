<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type { ProblemDetail, ProblemRevision } from '../features/problem/types'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'

const route = useRoute()
const { locale } = useLocale()
const slug = computed(() => String(route.params.slug ?? ''))
const problem = ref<ProblemDetail | null>(null)
const selectedLocale = ref('')
const view = ref<'statement' | 'revisions' | 'grants'>('statement')
const isLoading = ref(true)
const hasError = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')
const reason = ref('')
const isacting = ref(false)

const currentRevision = computed(() => problem.value?.currentRevision)
const content = computed(() => {
  const locales = currentRevision.value?.locales ?? []
  return (
    locales.find((item) => item.locale === selectedLocale.value) ?? locales[0]
  )
})
const availableLocales = computed(
  () => currentRevision.value?.locales.map((item) => item.locale) ?? [],
)

function syncSelectedLocale() {
  if (!availableLocales.value.includes(selectedLocale.value as never)) {
    selectedLocale.value =
      currentRevision.value?.locales[0]?.locale ?? locale.value
  }
}

async function loadProblem() {
  isLoading.value = true
  hasError.value = false
  errorMessage.value = ''
  try {
    problem.value = await problemApi.detail(slug.value)
    syncSelectedLocale()
  } catch (error: unknown) {
    hasError.value = true
    errorMessage.value = getApiErrorMessage(error, '题目不存在或暂无权限')
  } finally {
    isLoading.value = false
  }
}

async function run(action: () => Promise<void>) {
  isacting.value = true
  actionMessage.value = ''
  try {
    await action()
    actionMessage.value = '操作成功'
  } catch (error: unknown) {
    actionMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

function requireReason(): string | null {
  if (!reason.value.trim()) {
    actionMessage.value = '请填写操作原因'
    return null
  }
  return reason.value.trim()
}

function publish() {
  if (!problem.value) return
  const text = requireReason()
  if (!text) return
  void run(async () => {
    problem.value = await problemApi.publish(slug.value, {
      revisionId: problem.value!.currentRevisionId,
      reason: text,
    })
  })
}

function retract() {
  const text = requireReason()
  if (!text) return
  void run(async () => {
    await problemApi.retract(slug.value, { reason: text })
    await loadProblem()
  })
}

function restore() {
  const text = requireReason()
  if (!text) return
  void run(async () => {
    problem.value = await problemApi.restore(slug.value, { reason: text })
  })
}

function restoreRevision(revision: ProblemRevision) {
  const text = requireReason()
  if (!text) return
  void run(async () => {
    problem.value = await problemApi.restoreRevision(slug.value, revision.id, {
      reason: text,
    })
    syncSelectedLocale()
  })
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—'
}

watch(locale, syncSelectedLocale)
watch(slug, loadProblem)
onMounted(loadProblem)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      to="/problems"
    >
      ← {{ $t('problem.list') }}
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
        @click="loadProblem"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <template v-else-if="problem">
      <div class="page-heading">
        <div>
          <p class="eyebrow">
            {{ problem.bank.displayName }} /
            {{ problem.currentRevision.typeCode }}
          </p>
          <h1>{{ content?.title ?? problem.slug }}</h1>
          <p class="mono muted">
            {{ problem.slug }}
          </p>
        </div>
        <div class="action-column">
          <RouterLink
            class="primary"
            :to="`/problems/${problem.slug}/submit`"
          >
            {{ $t('problem.solve') }}
          </RouterLink>
          <RouterLink
            class="secondary"
            :to="`/problems/${problem.slug}/edit`"
          >
            {{ $t('common.edit') }}
          </RouterLink>
          <RouterLink
            class="secondary"
            :to="`/problems/${problem.slug}/testdata`"
          >
            测试数据
          </RouterLink>
          <RouterLink
            class="secondary"
            :to="`/problems/${problem.slug}/grants`"
          >
            权限
          </RouterLink>
        </div>
      </div>

      <div class="metadata-grid card">
        <div>
          <span>状态</span><strong>{{ problem.currentRevision.state }}</strong>
        </div>
        <div>
          <span>可见性</span><strong>{{ problem.currentRevision.visibility }}</strong>
        </div>
        <div>
          <span>时间限制</span><strong>{{ problem.currentRevision.timeLimitMs }} ms</strong>
        </div>
        <div>
          <span>内存限制</span><strong>{{
            Math.round(problem.currentRevision.memoryLimitKb / 1024)
          }}
            MiB</strong>
        </div>
        <div>
          <span>当前修订</span><strong>#{{ problem.currentRevision.revisionNo }}</strong>
        </div>
        <div>
          <span>更新时间</span><strong>{{ formatDate(problem.updatedAt) }}</strong>
        </div>
      </div>

      <div class="tabs">
        <button
          :class="{ active: view === 'statement' }"
          type="button"
          @click="view = 'statement'"
        >
          题面
        </button>
        <button
          :class="{ active: view === 'revisions' }"
          type="button"
          @click="view = 'revisions'"
        >
          修订历史
        </button>
        <button
          :class="{ active: view === 'grants' }"
          type="button"
          @click="view = 'grants'"
        >
          授权
        </button>
      </div>

      <article
        v-if="view === 'statement'"
        class="card problem-detail"
      >
        <div class="inline-toolbar">
          <label class="compact-label">
            语言
            <select v-model="selectedLocale">
              <option
                v-for="item in availableLocales"
                :key="item"
                :value="item"
              >
                {{ item }}
              </option>
            </select>
          </label>
        </div>
        <MarkdownRenderer
          :source="content?.statement || $t('problem.noStatement')"
        />
        <div
          v-if="content?.inputSpec || content?.outputSpec"
          class="problem-io"
        >
          <h2 v-if="content.inputSpec">
            {{ $t('problem.input') }}
          </h2>
          <MarkdownRenderer
            v-if="content.inputSpec"
            :source="content.inputSpec"
          />
          <h2 v-if="content.outputSpec">
            {{ $t('problem.output') }}
          </h2>
          <MarkdownRenderer
            v-if="content.outputSpec"
            :source="content.outputSpec"
          />
        </div>
      </article>

      <div
        v-else-if="view === 'revisions'"
        class="card"
      >
        <div class="data-table">
          <div class="data-row data-head">
            <span>修订</span><span>状态</span><span>可见性</span><span>创建时间</span><span>发布时间</span><span />
          </div>
          <div
            v-for="revision in problem.revisions"
            :key="revision.id"
            class="data-row"
          >
            <span>#{{ revision.revisionNo }}</span>
            <span>{{ revision.state }}</span>
            <span>{{ revision.visibility }}</span>
            <span>{{ formatDate(revision.createdAt) }}</span>
            <span>{{ formatDate(revision.publishedAt) }}</span>
            <button
              class="small-button"
              type="button"
              :disabled="isacting"
              @click="restoreRevision(revision)"
            >
              恢复
            </button>
          </div>
        </div>
      </div>

      <div
        v-else
        class="card"
      >
        <p
          v-if="problem.grants.length === 0"
          class="muted"
        >
          {{ $t('common.empty') }}
        </p>
        <div
          v-else
          class="data-table"
        >
          <div class="data-row data-head">
            <span>对象</span><span>权限</span><span>效果</span><span>过期时间</span><span>创建时间</span>
          </div>
          <div
            v-for="grant in problem.grants"
            :key="grant.id"
            class="data-row"
          >
            <span>{{ grant.subjectKind }} / {{ grant.subjectId }}</span>
            <span>{{ grant.permission }}</span>
            <span>{{ grant.effect }}</span>
            <span>{{ formatDate(grant.expiresAt) }}</span>
            <span>{{ formatDate(grant.createdAt) }}</span>
          </div>
        </div>
      </div>

      <div class="card privileged-panel">
        <label>
          管理操作原因（发布 / 撤回 / 恢复修订必填）
          <textarea
            v-model="reason"
            rows="2"
            maxlength="2048"
            placeholder="记录审核、撤回或恢复依据"
          />
        </label>
        <div class="button-row">
          <button
            class="primary"
            type="button"
            :disabled="isacting"
            @click="publish"
          >
            发布当前修订
          </button>
          <button
            class="danger"
            type="button"
            :disabled="isacting"
            @click="retract"
          >
            撤回题目
          </button>
          <button
            class="secondary"
            type="button"
            :disabled="isacting"
            @click="restore"
          >
            恢复题目
          </button>
        </div>
        <p
          v-if="actionMessage"
          :class="
            actionMessage === '操作成功' ? 'success-message' : 'error-message'
          "
        >
          {{ actionMessage }}
        </p>
      </div>
    </template>
  </section>
</template>
