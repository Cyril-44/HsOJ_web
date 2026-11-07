<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { postApi, commentsApi } from '../features/article/api'
import type { Post } from '../features/article/types'
import type { Reply } from '../shared/content/types'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
import ReplyList from '../shared/content/ReplyList.vue'
import ReplyComposer from '../shared/content/ReplyComposer.vue'
import ContentHistoryDrawer from '../shared/content/ContentHistoryDrawer.vue'
import { useDomain } from '../shared/domain/useDomain'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 博客详情：正文（Markdown）+ 作者编辑 + 版主审核 + 修订历史恢复
 * + 评论楼层（贴吧模式）。与讨论帖共享 ReplyList / ReplyComposer。
 */
const route = useRoute()
const auth = useAuthStore()
const { domainPath, can } = useDomain()

const slug = computed(() => String(route.params.slug ?? ''))
const comments = computed(() => commentsApi(slug.value))

const post = ref<Post | null>(null)
usePageTitle(() => post.value?.title)
const historyOpen = ref(false)
const isRestoringHistory = ref(false)
const replyResetKey = ref(0)
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success', true)

const isEditing = ref(false)
const editTitle = ref('')
const editBody = ref('')
const isSaving = ref(false)
const editError = useNotificationMessage('error', true)

const commentTarget = ref<Reply | null>(null)
const isCommenting = ref(false)
const commentError = useNotificationMessage('error')
const commentListRef = ref<InstanceType<typeof ReplyList> | null>(null)

const canModerate = computed(() => can('blog.moderate'))
const isAuthor = computed(() => post.value?.authorId === auth.user?.id)
const historyPage = (page: number) => postApi.revisionsPage(slug.value, page)
const historyRevision = async (revisionNo: number) =>
  (await postApi.revision(slug.value, revisionNo)).revision
let loadGeneration = 0

async function load(resource = slug.value) {
  const request = ++loadGeneration
  isLoading.value = true
  errorMessage.value = ''
  post.value = null
  isEditing.value = false
  editTitle.value = ''
  editBody.value = ''
  isSaving.value = false
  editError.value = ''
  commentError.value = ''
  actionMessage.value = ''
  historyOpen.value = false
  isRestoringHistory.value = false
  commentTarget.value = null
  isCommenting.value = false
  try {
    const result = await postApi.detail(resource)
    if (request !== loadGeneration || resource !== slug.value) return
    post.value = result.post
  } catch (error: unknown) {
    if (request === loadGeneration)
      errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (request === loadGeneration) isLoading.value = false
  }
}
watch(slug, (resource) => void load(resource), {
  immediate: true,
  flush: 'sync',
})

function beginEdit() {
  if (!post.value) return
  isEditing.value = true
  editTitle.value = post.value.title
  editBody.value = post.value.body
  editError.value = ''
}

async function saveEdit(reason: string) {
  if (!editTitle.value.trim() || !editBody.value.trim()) {
    editError.value = 'blog.formRequired'
    return
  }
  isSaving.value = true
  const resource = slug.value
  const request = loadGeneration
  try {
    const result = await postApi.update(resource, {
      title: editTitle.value.trim(),
      body: editBody.value,
      reason: reason.trim() || undefined,
    })
    if (request !== loadGeneration || resource !== slug.value) return
    post.value = result.post
    isEditing.value = false
    actionMessage.value = 'blog.updated'
  } catch (error: unknown) {
    if (request === loadGeneration) editError.value = getApiErrorMessage(error)
  } finally {
    if (request === loadGeneration) isSaving.value = false
  }
}

async function run(
  action: () => Promise<unknown>,
  apply?: (result: never) => void,
) {
  const resource = slug.value
  const request = loadGeneration
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    const result = await action()
    if (request !== loadGeneration || resource !== slug.value) return
    if (apply) apply(result as never)
  } catch (error: unknown) {
    if (request === loadGeneration)
      errorMessage.value = getApiErrorMessage(error)
  }
}

function retractPost(reason: string) {
  void run(
    () => postApi.retract(slug.value, reason),
    () => {
      if (post.value) post.value.deletedAt = new Date().toISOString()
      actionMessage.value = 'blog.retracted'
    },
  )
}

function restorePost(reason: string) {
  void run(
    () => postApi.restore(slug.value, reason),
    (result) => {
      const detail = result as { post: Post }
      post.value = detail.post
      actionMessage.value = 'blog.restored'
    },
  )
}

async function restoreRevision(revisionId: string, reason: string) {
  if (isRestoringHistory.value) return
  isRestoringHistory.value = true
  try {
    await run(
      () => postApi.restoreRevision(slug.value, revisionId, reason),
      (result) => {
        const detail = result as { post: Post }
        post.value = detail.post
        actionMessage.value = 'blog.revisionRestored'
      },
    )
  } finally {
    isRestoringHistory.value = false
  }
}

function moderate(state: 'published' | 'hidden' | 'removed', reason: string) {
  void run(
    () => postApi.moderate(slug.value, { state, reason }),
    (result) => {
      const detail = result as { post: Post }
      if (post.value) post.value.moderationState = detail.post.moderationState
      actionMessage.value = 'blog.moderated'
    },
  )
}

async function submitComment(payload: { body: string; parentId?: string }) {
  const resource = slug.value
  const request = loadGeneration
  const api = commentsApi(resource)
  isCommenting.value = true
  commentError.value = ''
  try {
    await api.create({
      parentId: payload.parentId,
      body: payload.body,
    })
    if (request !== loadGeneration || resource !== slug.value) return
    commentTarget.value = null
    await commentListRef.value?.reload()
    replyResetKey.value++
  } catch (error: unknown) {
    if (request === loadGeneration)
      commentError.value = getApiErrorMessage(error)
  } finally {
    if (request === loadGeneration) isCommenting.value = false
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}
</script>

<template>
  <section class="page">
    <RouterLink class="back-link" :to="domainPath('/blogs')">
      ← {{ $t('blog.title') }}
    </RouterLink>

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>

    <template v-else-if="post">
      <div class="content-actionbar">
        <span class="content-tabs"
          ><RouterLink :to="domainPath('/blogs')">{{
            $t('blog.title')
          }}</RouterLink
          ><span aria-hidden="true">/</span
          ><strong>{{ $t('blog.postTitle') }}</strong></span
        >
        <div class="content-actions">
          <button
            v-if="isAuthor"
            type="button"
            class="secondary"
            @click="historyOpen = true"
          >
            {{ $t('contentHistory.title') }}
          </button>
          <button
            v-if="isAuthor && !isEditing"
            type="button"
            class="secondary"
            @click="beginEdit"
          >
            {{ $t('common.edit') }}
          </button>
        </div>
      </div>
      <div class="card blog-post">
        <div class="blog-post-head">
          <h1>{{ post.title }}</h1>
          <span
            v-if="post.moderationState !== 'published'"
            class="blog-state-badge"
            >{{ $t(`moderation.${post.moderationState}`) }}</span
          >
        </div>
        <p class="muted blog-post-meta">
          <RouterLink :to="`/users/${post.authorId}/profile`">
            {{ $t('blog.author') }}
          </RouterLink>
          · {{ formatTime(post.createdAt) }} ·
          {{ $t('blog.revisionNo', { n: post.revisionNo }) }}
        </p>
        <p v-if="post.deletedAt" class="error-message">
          {{ $t('blog.retractedNote') }}
        </p>

        <MarkdownRenderer :source="post.body" />

        <div v-if="isAuthor && !isEditing" class="blog-toolbar">
          <ReasonAction
            v-if="!post.deletedAt"
            :action-label="$t('blog.retract')"
            :auto-reason="$t('blog.reasons.retract')"
            button-class="secondary"
            @run="retractPost"
          />
          <ReasonAction
            v-else
            :action-label="$t('common.restore')"
            :auto-reason="$t('blog.reasons.restore')"
            button-class="secondary"
            @run="restorePost"
          />
        </div>

        <form v-if="isEditing" class="blog-edit-form" @submit.prevent>
          <label>
            {{ $t('blog.postTitle') }}
            <input v-model="editTitle" maxlength="200" />
          </label>
          <div class="editor-field">
            <div class="field-label">
              {{ $t('blog.postBody') }}
            </div>
            <MarkdownEditor v-model="editBody" />
          </div>

          <div class="button-row">
            <ReasonAction
              :action-label="$t('common.save')"
              :auto-reason="$t('blog.reasons.edit')"
              button-class="primary"
              :disabled="isSaving"
              @run="saveEdit"
            />
            <button class="secondary" type="button" @click="isEditing = false">
              {{ $t('common.cancel') }}
            </button>
          </div>
        </form>
      </div>

      <!-- 版主审核 -->
      <PermissionGuard permission="blog.moderate">
        <div class="card blog-moderation">
          <h2>{{ $t('blog.moderation') }}</h2>
          <div class="blog-moderation-actions">
            <ReasonAction
              v-if="post.moderationState !== 'hidden'"
              :action-label="$t('moderation.hide')"
              :auto-reason="$t('blog.reasons.hide')"
              button-class="secondary"
              @run="(reason) => moderate('hidden', reason)"
            />
            <ReasonAction
              v-if="post.moderationState !== 'removed'"
              :action-label="$t('moderation.remove')"
              :auto-reason="$t('blog.reasons.remove')"
              button-class="secondary"
              @run="(reason) => moderate('removed', reason)"
            />
            <ReasonAction
              v-if="post.moderationState !== 'published'"
              :action-label="$t('moderation.publish')"
              :auto-reason="$t('blog.reasons.publish')"
              button-class="secondary"
              @run="(reason) => moderate('published', reason)"
            />
          </div>
        </div>
        <template #fallback>
          <span />
        </template>
      </PermissionGuard>

      <!-- 评论楼层 -->
      <h2 class="blog-comments-title">
        {{ $t('blog.comments') }}
      </h2>
      <ReplyList
        ref="commentListRef"
        :api="comments"
        :can-moderate="canModerate"
        :query="{ sort: 'floor', order: 'asc' }"
        @reply-to="(reply) => (commentTarget = reply)"
      />

      <ReplyComposer
        permission="blog.comment"
        :reply-target="commentTarget"
        :reset-key="replyResetKey"
        :is-submitting="isCommenting"
        @cancel-reply="commentTarget = null"
        @submitted="submitComment"
      />
      <ContentHistoryDrawer
        :resource-key="slug"
        :open="historyOpen && isAuthor"
        :title="$t('contentHistory.title')"
        :current-version="post.revisionNo"
        :load-page="historyPage"
        :load-revision="historyRevision"
        :can-restore="isAuthor"
        :restoring="isRestoringHistory"
        @close="historyOpen = false"
        @restore="(revision, reason) => restoreRevision(revision.id, reason)"
      />
    </template>
  </section>
</template>

<style scoped>
.blog-post {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.content-actionbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}
.content-tabs,
.content-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.content-tabs {
  color: var(--muted);
}

.blog-post-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.blog-state-badge {
  font-size: 13px;
  color: #b8860b;
}

.blog-post-meta {
  font-size: 13px;
}

.blog-toolbar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  border-top: 1px solid color-mix(in srgb, currentColor 10%, transparent);
  padding-top: 10px;
}

.blog-edit-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.blog-edit-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}

.blog-moderation-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.blog-comments-title {
  margin-top: 8px;
}
</style>
