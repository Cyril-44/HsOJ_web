<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'
import { useWorkspace } from '../shared/domain/useWorkspace'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
const router = useRouter()
const { t: i18nT } = useI18n()
const { teamId, isTeamWorkspace, workspacePath, isPersonalWorkspace } =
  useWorkspace()
const isCreating = ref(false)
const createError = useNotificationMessage('error')
import { postApi } from '../features/article/api'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import { blogContext } from '../shared/domain/content-context'
import { validateSlug } from '../shared/forms/validation'
const visibilityConcept = computed(() =>
  blogContext(
    isTeamWorkspace.value ? 'team' : 'site',
    isPersonalWorkspace.value,
  ),
)
const slug = ref('')
const title = ref('')
const body = ref('')
const formVisibility = computed(() => visibilityConcept.value.postVisibility)

async function createPost() {
  const issue =
    validateSlug(slug.value) ??
    (title.value.trim() && body.value.trim()
      ? null
      : i18nT('blog.formRequired'))
  if (issue) {
    createError.value = issue
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    const result = await postApi.create({
      teamId: teamId.value,
      slug: slug.value.trim(),
      title: title.value.trim(),
      body: body.value,
      visibility: formVisibility.value,
    })
    await router.push(workspacePath(`/blogs/${result.post.slug}`))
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
        ><RouterLink :to="workspacePath('/blogs')">{{
          $t('blog.title')
        }}</RouterLink
        ><span aria-hidden="true">/</span
        ><strong>{{ $t('blog.newPost') }}</strong></span
      >
    </div>
    <PermissionGuard permission="blog.create">
      <form class="card blog-new-form" @submit.prevent="createPost">
        <!-- 归属说明：可见性由创建上下文的域决定，不可选择 -->
        <p class="blog-ownership-notice">
          {{ $t(visibilityConcept.noticeKey) }}
          <span class="mono">({{ visibilityConcept.postVisibility }})</span>
        </p>
        <div class="blog-form-grid">
          <label>
            {{ $t('blog.slug') }}
            <input
              v-model="slug"
              required
              pattern="[a-z0-9][a-z0-9_\-]{1,127}"
              placeholder="my-first-blog"
            />
          </label>
        </div>
        <label>
          {{ $t('blog.postTitle') }}
          <input v-model="title" maxlength="200" required />
        </label>
        <div class="editor-field">
          <div class="field-label">
            {{ $t('blog.postBody') }}
          </div>
          <MarkdownEditor v-model="body" />
        </div>

        <div class="button-row">
          <button class="primary" type="submit" :disabled="isCreating">
            {{ $t('blog.publishPost') }}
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
