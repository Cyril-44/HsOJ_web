<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'
import { useWorkspace } from '../shared/domain/useWorkspace'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
import { discussionApi } from '../features/discussion/api'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import { problemApi } from '../features/problem/api'
import { selectContent } from '../features/problem/statement'
import { useLocale } from '../shared/i18n/useLocale'
import { parseProblemSlugQuery } from '../features/discussion/problem-query'
const router = useRouter()
const route = useRoute()
const { t: i18nT } = useI18n()
const { teamId, workspacePath } = useWorkspace()
const { locale } = useLocale()
const isCreating = ref(false)
const createError = useNotificationMessage('error')
const newTitle = ref('')
const newBody = ref('')
const problemSlug = computed(() => parseProblemSlugQuery(route.query.problem))
let prefilledTitle = ''
let prefilledBody = ''
let problemRequest = 0
function escapeMarkdown(value: string) {
  return value.replace(/[\\`*_{}\[\]()#+.!|>~-]/g, '\\$&')
}
function markdownLink(title: string, url: string) {
  return `[${escapeMarkdown(title)}](${url.replace(/[()\\]/g, '\\$&')})`
}
watch(
  [problemSlug, locale],
  async ([slug]) => {
    const request = ++problemRequest
    if (newTitle.value === prefilledTitle)
      newTitle.value = slug ? `【${slug}】 ` : ''
    if (newBody.value === prefilledBody) newBody.value = ''
    prefilledTitle = slug ? `【${slug}】 ` : ''
    if (newTitle.value === '' || newTitle.value === prefilledTitle)
      newTitle.value = prefilledTitle
    if (!slug) return
    const url = workspacePath(`/problems/${encodeURIComponent(slug)}`)
    const slugCitation = `\n\n---\n\n${i18nT('discussion.problemReference')}：${markdownLink(slug, url)}\n`
    if (newBody.value === '' || newBody.value === prefilledBody) {
      newBody.value = slugCitation
      prefilledBody = slugCitation
    }
    let title = slug
    try {
      const detail = await problemApi.detail(slug)
      if (request !== problemRequest || slug !== problemSlug.value) return
      title =
        selectContent(detail.currentRevision.branches, locale.value)?.title ||
        slug
    } catch {
      // A readable slug still provides a useful reference when access is unavailable.
    }
    if (request !== problemRequest || slug !== problemSlug.value) return
    const titledCitation = `\n\n---\n\n${i18nT('discussion.problemReference')}：${markdownLink(title, url)}\n`
    if (newBody.value === slugCitation) {
      newBody.value = titledCitation
      prefilledBody = titledCitation
    }
  },
  { immediate: true },
)
async function createThread() {
  if (!newTitle.value.trim() || !newBody.value.trim()) {
    createError.value = i18nT('discussion.formRequired')
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    const result = await discussionApi.create({
      teamId: teamId.value,
      title: newTitle.value.trim(),
      body: newBody.value,
    })
    await router.push(workspacePath(`/discussions/${result.discussion.id}`))
  } catch (error: unknown) {
    createError.value = getApiErrorMessage(error)
  } finally {
    isCreating.value = false
  }
}
</script>
<template>
  <section class="page">
    <div class="content-actionbar">
      <span class="content-tabs"
        ><RouterLink
          :to="{
            path: workspacePath('/discussions'),
            query: problemSlug ? { problem: problemSlug } : {},
          }"
          >{{ $t('discussion.title') }}</RouterLink
        ><span aria-hidden="true">/</span
        ><strong>{{ $t('discussion.newThread') }}</strong></span
      >
    </div>
    <PermissionGuard permission="discussion.create">
      <form class="card discussion-new-form" @submit.prevent="createThread">
        <label>
          {{ $t('discussion.threadTitle') }}
          <input v-model="newTitle" maxlength="200" required />
        </label>
        <div class="editor-field">
          <div class="field-label">
            {{ $t('discussion.opBody') }}
          </div>
          <MarkdownEditor v-model="newBody" />
        </div>

        <div class="button-row">
          <button class="primary" type="submit" :disabled="isCreating">
            {{ $t('discussion.publishThread') }}
          </button>
        </div>
      </form>
    </PermissionGuard>
  </section>
</template>
<style scoped>
form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.content-actionbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
  margin-bottom: 14px;
}
.content-tabs {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--muted);
}
label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.checkbox-label {
  flex-direction: row;
}
</style>
