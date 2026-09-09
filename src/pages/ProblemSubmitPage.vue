<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type { ProblemDetail } from '../features/problem/types'
import { submissionApi } from '../features/submission/api'
import { teamApi } from '../features/team/api'
import type { Team } from '../features/team/types'
import CodeEditor from '../shared/components/CodeEditor.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'

const route = useRoute()
const router = useRouter()
const { locale } = useLocale()
const slug = computed(() => String(route.params.slug ?? ''))
const problem = ref<ProblemDetail | null>(null)
const teams = ref<Team[]>([])
const language = ref<'python3' | 'go' | 'cpp17'>('python3')
const teamId = ref('')
const openSource = ref<boolean | null>(null)
const source = ref('')
const isLoading = ref(true)
const isSubmitting = ref(false)
const errorMessage = ref('')

const templates = {
  python3:
    'import sys\n\ndef main():\n    pass\n\nif __name__ == "__main__":\n    main()\n',
  go: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("HsOJ")\n}\n',
  cpp17:
    '#include <bits/stdc++.h>\n\nint main() {\n    std::ios::sync_with_stdio(false);\n    std::cout << "HsOJ" << std::endl;\n}\n',
}

const editorLanguage = computed(() =>
  language.value === 'cpp17' ? 'cpp' : language.value,
)
const content = computed(
  () =>
    problem.value?.currentRevision.locales.find(
      (item) => item.locale === locale.value,
    ) ?? problem.value?.currentRevision.locales[0],
)

function changeLanguage(value: 'python3' | 'go' | 'cpp17') {
  language.value = value
  if (!source.value.trim()) source.value = templates[value]
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const [detail, teamResult] = await Promise.all([
      problemApi.detail(slug.value),
      teamApi.list(),
    ])
    problem.value = detail
    teams.value = teamResult.items
    source.value = templates[language.value]
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function submit() {
  if (!source.value.trim()) {
    errorMessage.value = '代码不能为空'
    return
  }
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    const submission = await submissionApi.create({
      problemSlug: slug.value,
      language: language.value,
      source: source.value,
      teamId: teamId.value || null,
      openSource: openSource.value,
    })
    await router.push(`/submissions/${submission.id}`)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error, '提交失败，评测队列暂不可用')
  } finally {
    isSubmitting.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="`/problems/${slug}`"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else>
      <div class="page-heading">
        <div>
          <p class="eyebrow">
            {{ problem?.slug }}
          </p>
          <h1>{{ content?.title ?? $t('problem.submitCode') }}</h1>
        </div>
        <button
          class="primary"
          type="button"
          :disabled="isSubmitting"
          @click="submit"
        >
          {{ isSubmitting ? $t('common.loading') : $t('common.submit') }}
        </button>
      </div>
      <p
        v-if="errorMessage"
        class="error-message card"
      >
        {{ errorMessage }}
      </p>

      <form
        class="card submit-options"
        @submit.prevent="submit"
      >
        <label>
          语言
          <select
            :value="language"
            @change="
              changeLanguage(
                ($event.target as HTMLSelectElement).value as
                  'python3' | 'go' | 'cpp17',
              )
            "
          >
            <option value="python3">Python 3</option>
            <option value="go">Go</option>
            <option value="cpp17">C++ 17</option>
          </select>
        </label>
        <label>
          团队（可选）
          <select v-model="teamId">
            <option value="">个人提交</option>
            <option
              v-for="team in teams"
              :key="team.id"
              :value="team.id"
            >
              {{ team.name }}
            </option>
          </select>
        </label>
        <label class="checkbox-label">
          <input
            type="checkbox"
            :checked="openSource === true"
            @change="
              openSource = ($event.target as HTMLInputElement).checked
                ? true
                : null
            "
          >
          开源本次提交
        </label>
        <p class="muted">
          不选择时使用账户默认开源偏好。
        </p>
      </form>
      <div class="card editor-card">
        <CodeEditor
          v-model="source"
          :language="editorLanguage"
        />
      </div>
    </template>
  </section>
</template>
