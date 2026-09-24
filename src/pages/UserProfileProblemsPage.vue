<script setup lang="ts">
import { selectContent } from '../features/problem/statement'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type { ProblemRevision, ProblemSummary } from '../features/problem/types'
import { useLocale } from '../shared/i18n/useLocale'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 个人主页 · 我出的题目：归属域 = 该用户个人域（domainId == 用户 UUID）。
 * 服务端过滤（designed）+ 客户端兜底双保险；本人的列表提供
 * 「新建题目」入口（?domain= 显式指定个人域归属）。
 */
const route = useRoute()
const auth = useAuthStore()
const { locale } = useLocale()

const userId = computed(() => String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const problems = ref<ProblemSummary[]>([])
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await problemApi.list({ domainId: userId.value })
    // 客户端兜底：后端参数未上线时按归属域过滤。
    problems.value = result.items.filter(
      (item) => item.domainId === userId.value,
    )
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

function localized(revision: ProblemRevision) {
  return (
    selectContent(revision.locales, locale.value)
  )
}

onMounted(load)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <h1>
        {{
          isSelf
            ? $t('profile.tabs.problems')
            : $t('profile.tabs.other.problems')
        }}
      </h1>
      <RouterLink
        v-if="isSelf"
        class="primary"
        :to="`/problems/new?domain=${userId}`"
      >
        + {{ $t('personalProblem.new') }}
      </RouterLink>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="problems.length === 0"
      class="card status-card"
    >
      {{ $t('common.empty') }}
    </div>
    <div
      v-else
      class="card"
    >
      <RouterLink
        v-for="problem in problems"
        :key="problem.id"
        class="creation-row"
        :to="`/problems/${problem.slug}`"
      >
        <span class="mono">{{ problem.slug }}</span>
        <span>{{ localized(problem.currentRevision)?.title ?? problem.slug }}</span>
        <span
          v-if="problem.isGloballyExposed"
          :title="$t('problem.isGloballyExposed')"
        >🌐</span>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.creation-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  text-decoration: none;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
}

.creation-row:last-child {
  border-bottom: none;
}

.creation-row:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}
</style>
