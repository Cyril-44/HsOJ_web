<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { postApi, commentsApi } from '../features/article/api'
import type { Post, PostRevision } from '../features/article/types'
import type { Reply } from '../shared/content/types'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
import ReplyList from '../shared/content/ReplyList.vue'
import ReplyComposer from '../shared/content/ReplyComposer.vue'
import { useDomain } from '../shared/domain/useDomain'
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
const revisions = ref<PostRevision[]>([])
const isLoading = ref(true)
const errorMessage = ref('')
const actionMessage = ref('')

const isEditing = ref(false)
const editTitle = ref('')
const editBody = ref('')
const isSaving = ref(false)
const editError = ref('')

const commentTarget = ref<Reply | null>(null)
const isCommenting = ref(false)
const commentError = ref('')
const commentListRef = ref<InstanceType<typeof ReplyList> | null>(null)

const canModerate = computed(() => can('blog.moderate'))
const isAuthor = computed(() => post.value?.authorId === auth.user?.id)

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await postApi.detail(slug.value)
    post.value = result.post
    revisions.value = result.revisions
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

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
  try {
    const result = await postApi.update(slug.value, {
      title: editTitle.value.trim(),
      body: editBody.value,
      reason: reason.trim() || undefined,
    })
    post.value = result.post
    revisions.value = result.revisions
    isEditing.value = false
    actionMessage.value = 'blog.updated'
  } catch (error: unknown) {
    editError.value = getApiErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

async function run(action: () => Promise<unknown>, apply?: (result: never) => void) {
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    const result = await action()
    if (apply) apply(result as never)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

function retractPost(reason: string) {
  void run(() => postApi.retract(slug.value, reason), () => {
    if (post.value) post.value.deletedAt = new Date().toISOString()
    actionMessage.value = 'blog.retracted'
  })
}

function restorePost(reason: string) {
  void run(() => postApi.restore(slug.value, reason), (result) => {
    const detail = result as { post: Post; revisions: PostRevision[] }
    post.value = detail.post
    revisions.value = detail.revisions
    actionMessage.value = 'blog.restored'
  })
}

function restoreRevision(revisionId: string, reason: string) {
  void run(
    () => postApi.restoreRevision(slug.value, revisionId, reason),
    (result) => {
      const detail = result as { post: Post; revisions: PostRevision[] }
      post.value = detail.post
      revisions.value = detail.revisions
      actionMessage.value = 'blog.revisionRestored'
    },
  )
}

function moderate(state: 'published' | 'hidden' | 'removed', reason: string) {
  void run(() => postApi.moderate(slug.value, { state, reason }), (result) => {
    const detail = result as { post: Post }
    if (post.value) post.value.moderationState = detail.post.moderationState
    actionMessage.value = 'blog.moderated'
  })
}

async function submitComment(payload: { body: string }) {
  isCommenting.value = true
  commentError.value = ''
  try {
    await comments.value.create({
      parentId: commentTarget.value?.id,
      body: payload.body,
    })
    commentTarget.value = null
    await commentListRef.value?.reload()
  } catch (error: unknown) {
    commentError.value = getApiErrorMessage(error)
  } finally {
    isCommenting.value = false
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

onMounted(load)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath('/blogs')"
    >
      ← {{ $t('blog.title') }}
    </RouterLink>

    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionMessage"
      class="success-message card"
    >
      {{ $t(actionMessage) }}
    </p>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else-if="post">
      <div class="card blog-post">
        <div class="blog-post-head">
          <h1>{{ post.title }}</h1>
          <span
            v-if="post.moderationState !== 'published'"
            class="blog-state-badge"
          >{{ $t(`moderation.${post.moderationState}`) }}</span>
        </div>
        <p class="muted blog-post-meta">
          <RouterLink :to="`/users/${post.authorId}/profile`">
            {{ $t('blog.author') }}
          </RouterLink> ·
          {{ formatTime(post.createdAt) }} ·
          {{ $t('blog.revisionNo', { n: post.revisionNo }) }}
        </p>
        <p
          v-if="post.deletedAt"
          class="error-message"
        >
          {{ $t('blog.retractedNote') }}
        </p>

        <MarkdownRenderer :source="post.body" />

        <div
          v-if="isAuthor && !isEditing"
          class="blog-toolbar"
        >
          <button
            class="secondary"
            type="button"
            @click="beginEdit"
          >
            {{ $t('common.edit') }}
          </button>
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

        <form
          v-if="isEditing"
          class="blog-edit-form"
          @submit.prevent
        >
          <label>
            {{ $t('blog.postTitle') }}
            <input
              v-model="editTitle"
              maxlength="200"
            >
          </label>
          <label>
            {{ $t('blog.postBody') }}
            <MarkdownEditor v-model="editBody" />
          </label>
          <p
            v-if="editError"
            class="error-message"
          >
            {{ editError.startsWith('blog.') ? $t(editError) : editError }}
          </p>
          <div class="button-row">
            <ReasonAction
              :action-label="$t('common.save')"
              :auto-reason="$t('blog.reasons.edit')"
              button-class="primary"
              :disabled="isSaving"
              @run="saveEdit"
            />
            <button
              class="secondary"
              type="button"
              @click="isEditing = false"
            >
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

      <!-- 修订历史 -->
      <details class="card blog-revisions">
        <summary>{{ $t('blog.revisionHistory') }}（{{ revisions.length }}）</summary>
        <div
          v-for="revision in revisions"
          :key="revision.id"
          class="blog-revision-row"
        >
          <span class="mono">r{{ revision.revisionNo }}</span>
          <span class="muted">{{ formatTime(revision.createdAt) }}</span>
          <span class="muted blog-revision-reason">{{ revision.reason || '—' }}</span>
          <ReasonAction
            v-if="revision.state !== 'active'"
            :action-label="$t('common.restore')"
            :auto-reason="$t('blog.reasons.restoreRevision')"
            button-class="secondary"
            @run="(reason) => restoreRevision(revision.id, reason)"
          />
        </div>
      </details>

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

      <p
        v-if="commentError"
        class="error-message"
      >
        {{ commentError }}
      </p>
      <div
        v-if="commentTarget"
        class="comment-target-banner"
      >
        <span>{{ $t('reply.replyingTo', { floor: commentTarget.floor }) }}</span>
        <button
          class="secondary-action"
          type="button"
          @click="commentTarget = null"
        >
          {{ $t('common.cancel') }}
        </button>
      </div>
      <ReplyComposer
        permission="blog.comment"
        :reply-to-floor="commentTarget?.floor"
        :is-submitting="isCommenting"
        @submitted="submitComment"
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

.blog-revisions summary {
  cursor: pointer;
}

.blog-revision-row {
  display: grid;
  grid-template-columns: 48px 170px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
  font-size: 13px;
  border-top: 1px dashed color-mix(in srgb, currentColor 15%, transparent);
}

.blog-comments-title {
  margin-top: 8px;
}

.comment-target-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
  background: color-mix(in srgb, #4c6ef5 10%, transparent);
}
</style>
