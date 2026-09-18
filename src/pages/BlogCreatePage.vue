<script setup lang="ts">
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
const router = useRouter()
const { t: i18nT } = useI18n()
const { apiDomainId, domainPath, kind } = useDomain()
const isCreating = ref(false)
const createError = useNotificationMessage('error')
import { postApi } from '../features/article/api'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import { visibilityConceptFor } from '../shared/domain/object-visibility'
const visibilityConcept = computed(() => visibilityConceptFor(kind.value))
const slug = ref('')
const title = ref('')
const body = ref('')
const formVisibility = computed(() => visibilityConcept.value.postVisibility)

const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{1,127}$/

async function createPost() {
  if (!SLUG_PATTERN.test(slug.value.trim())) {
    createError.value = i18nT('blog.slugInvalid')
    return
  }
  if (!title.value.trim() || !body.value.trim()) {
    createError.value = i18nT('blog.formRequired')
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    const result = await postApi.create({
      domainId: apiDomainId.value,
      slug: slug.value.trim(),
      title: title.value.trim(),
      body: body.value,
      visibility: formVisibility.value,
    })
    await router.push(domainPath(`/blogs/${result.post.slug}`))
  } catch (error: unknown) {
    createError.value = getApiErrorMessage(error)
  } finally {
    isCreating.value = false
  }
}
</script>
<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath('/blogs')"
    >
      ← {{ $t('blog.title') }}
    </RouterLink>
    <h1>{{ $t('blog.newPost') }}</h1>
    <PermissionGuard permission="blog.create">
      <form
        class="card blog-new-form"
        @submit.prevent="createPost"
      >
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
              pattern="[a-z0-9][a-z0-9_-]{1,127}"
              placeholder="my-first-blog"
            >
          </label>
        </div>
        <label>
          {{ $t('blog.postTitle') }}
          <input
            v-model="title"
            maxlength="200"
            required
          >
        </label>
        <div class="editor-field">
          <div class="field-label">
            {{ $t('blog.postBody') }}
          </div>
          <MarkdownEditor v-model="body" />
        </div>

        <div class="button-row">
          <button
            class="primary"
            type="submit"
            :disabled="isCreating"
          >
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
label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.checkbox-label {
  flex-direction: row;
}
</style>
