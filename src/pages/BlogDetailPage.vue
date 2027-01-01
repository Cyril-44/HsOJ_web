<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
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
import UserIdentity from '../shared/components/UserIdentity.vue'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { usePageTitle } from '../shared/navigation/usePageTitle'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

/**
 * 博客详情：正文（Markdown）+ 作者编辑 + 版主审核 + 修订历史恢复
 * + 评论楼层（贴吧模式）。与讨论帖共享 ReplyList / ReplyComposer。
 */
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const { workspacePath, can } = useWorkspace()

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
const isUpdatingSettings = ref(false)

const canModerate = computed(() => can('blog.moderate'))
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const isAuthor = computed(() => post.value?.authorId === auth.user?.id)
const historyPage = (page: number) => postApi.revisionsPage(slug.value, page)
const historyRevision = async (revisionNo: number) =>
  (await postApi.revision(slug.value, revisionNo)).revision
const isVoting = ref(false)
let loadGeneration = 0

async function load(resource = slug.value) {
  const request = ++loadGeneration
  isVoting.value = false
  isUpdatingSettings.value = false
  if (!resource) {
    post.value = null
    isLoading.value = false
    return
  }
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
      void router.push(workspacePath('/blogs'))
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
        if (post.value) {
          post.value = {
            ...detail.post,
            isPinned: post.value.isPinned,
            commentsLocked: post.value.commentsLocked,
          }
        } else {
          post.value = detail.post
        }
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

async function updatePostSetting(
  setting: 'pinned' | 'commentsLocked',
  reason: string,
) {
  if (!post.value || isUpdatingSettings.value) return
  const resource = slug.value
  const request = loadGeneration
  const value = !post.value[setting === 'pinned' ? 'isPinned' : 'commentsLocked']
  isUpdatingSettings.value = true
  try {
    await run(
      () => postApi.updateSettings(resource, { [setting]: value, reason }),
      (result) => {
        const settings = result as {
          isPinned: boolean
          commentsLocked: boolean
        }
        if (!post.value) return
        post.value.isPinned = settings.isPinned
        post.value.commentsLocked = settings.commentsLocked
        if (settings.commentsLocked) commentTarget.value = null
        actionMessage.value = value
          ? setting === 'pinned'
            ? 'blog.pinned'
            : 'blog.commentsLocked'
          : setting === 'pinned'
            ? 'blog.unpinned'
            : 'blog.commentsUnlocked'
      },
    )
  } finally {
    if (request === loadGeneration && resource === slug.value)
      isUpdatingSettings.value = false
  }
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
    if (request === loadGeneration) {
      const code =
        typeof error === 'object' && error !== null && 'response' in error
          ? (
              error as {
                response?: { data?: { error?: { code?: string } } }
              }
            ).response?.data?.error?.code
          : undefined
      if (code === 'blog_comments_locked' && post.value) {
        post.value.commentsLocked = true
        commentTarget.value = null
      }
      commentError.value = getApiErrorMessage(error)
    }
  } finally {
    if (request === loadGeneration) isCommenting.value = false
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

async function submitVote(target: 'like' | 'dislike') {
  if (!post.value || !auth.isAuthenticated || isVoting.value) return
  const request = loadGeneration
  const article = post.value
  const next = article.myVote === target ? 'none' : target
  isVoting.value = true
  try {
    const summary = await postApi.vote(slug.value, next)
    if (request !== loadGeneration || post.value !== article) return
    article.likeCount = summary.likeCount
    article.dislikeCount = summary.dislikeCount
    article.myVote = summary.myVote ?? ''
  } catch (error: unknown) {
    if (request === loadGeneration)
      errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (request === loadGeneration) isVoting.value = false
  }
}
</script>

<template>
  <section class="page">
    <RouterLink class="back-link" :to="workspacePath('/blogs')">
      ← {{ $t('blog.title') }}
    </RouterLink>

    <template v-if="isLoading" />

    <template v-else-if="post">
      <div class="content-actionbar">
        <span class="content-tabs"
          ><RouterLink :to="workspacePath('/blogs')">{{
            $t('blog.title')
          }}</RouterLink
          ><span aria-hidden="true">/</span
          ><strong>{{ $t('blog.postTitle') }}</strong></span
        >
        <div class="content-actions">
          <template v-if="isPlatformAdmin && !isEditing && !post.deletedAt">
            <ReasonAction
              :action-label="$t(post.isPinned ? 'blog.unpin' : 'blog.pin')"
              :auto-reason="$t(post.isPinned ? 'blog.reasons.unpin' : 'blog.reasons.pin')"
              button-class="secondary editor-action editor-action--neutral"
              :disabled="isUpdatingSettings"
              @run="(reason) => updatePostSetting('pinned', reason)"
            />
            <ReasonAction
              :action-label="$t(post.commentsLocked ? 'blog.enableComments' : 'blog.disableComments')"
              :auto-reason="$t(post.commentsLocked ? 'blog.reasons.enableComments' : 'blog.reasons.disableComments')"
              button-class="secondary editor-action editor-action--neutral"
              :disabled="isUpdatingSettings"
              @run="(reason) => updatePostSetting('commentsLocked', reason)"
            />
          </template>
          <button
            v-if="isAuthor"
            type="button"
            class="secondary editor-action editor-action--neutral"
            @click="historyOpen = true"
          >
            {{ $t('contentHistory.title') }}
          </button>
          <button
            v-if="isAuthor && !isEditing"
            type="button"
            class="secondary editor-action editor-action--neutral"
            :disabled="isUpdatingSettings"
            @click="beginEdit"
          >
            {{ $t('common.edit') }}
          </button>
          <ReasonAction
            v-if="(isAuthor || canModerate) && !isEditing && !post.deletedAt"
            :action-label="$t('blog.retract')"
            :auto-reason="$t('blog.reasons.retract')"
            button-class="secondary editor-action editor-action--danger"
            @run="retractPost"
          />
          <PermissionGuard v-if="!isEditing" permission="blog.moderate">
            <ReasonAction
              v-if="post.moderationState !== 'hidden'"
              :action-label="$t('moderation.hide')"
              :auto-reason="$t('blog.reasons.hide')"
              button-class="secondary editor-action editor-action--danger"
              @run="(reason) => moderate('hidden', reason)"
            />
            <ReasonAction
              v-if="post.moderationState !== 'published'"
              :action-label="$t('moderation.publish')"
              :auto-reason="$t('blog.reasons.publish')"
              button-class="secondary editor-action editor-action--publish"
              @run="(reason) => moderate('published', reason)"
            />
            <template #fallback><span /></template>
          </PermissionGuard>
          <template v-if="isEditing">
            <ReasonAction
              :action-label="$t('common.save')"
              :auto-reason="$t('blog.reasons.edit')"
              button-class="primary editor-action editor-action--publish"
              :disabled="isSaving"
              @run="saveEdit"
            />
            <button
              class="secondary editor-action editor-action--neutral"
              type="button"
              @click="isEditing = false"
            >
              {{ $t('common.cancel') }}
            </button>
          </template>
        </div>
      </div>
      <div class="card blog-post">
        <div class="blog-post-head">
          <h1 v-show="!isEditing">{{ post.title }}</h1>
          <span v-if="post.isPinned" class="blog-state-badge">{{ $t('blog.pinned') }}</span>
          <span v-if="post.commentsLocked" class="blog-state-badge">{{ $t('blog.commentsLocked') }}</span>
          <span
            v-if="post.moderationState !== 'published'"
            class="blog-state-badge"
            >{{ $t(`moderation.${post.moderationState}`) }}</span
          >
        </div>
        <p class="muted blog-post-meta">
          <UserIdentity
            :user-id="post.authorId"
            :display-name="post.authorDisplayName ?? ''"
            :role="post.authorRole ?? 'user'"
            :tags="post.authorTags ?? []"
            :fallback-label="$t('blog.author')"
            compact
          />
          · {{ formatTime(post.createdAt) }} ·
          {{ $t('blog.revisionNo', { n: post.revisionNo }) }}
        </p>
        <p v-if="post.deletedAt" class="error-message">
          {{ $t('blog.retractedNote') }}
        </p>

        <MarkdownRenderer v-show="!isEditing" :source="post.body" />

        <div v-if="!isEditing" class="blog-vote-bar">
          <button
            type="button"
            class="blog-vote-btn"
            :class="{ active: post.myVote === 'like' }"
            :disabled="!auth.isAuthenticated || isVoting || Boolean(post.deletedAt)"
            :aria-pressed="post.myVote === 'like'"
            :aria-label="`${$t('blog.like')} ${post.likeCount ?? 0}`"
            @click="submitVote('like')"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M7 10v12" />
              <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
            </svg>
            <span>{{ $t('blog.like') }}</span>
            <span class="vote-count">{{ post.likeCount ?? 0 }}</span>
          </button>
          <button
            type="button"
            class="blog-vote-btn blog-vote-btn--dislike"
            :class="{ active: post.myVote === 'dislike' }"
            :disabled="!auth.isAuthenticated || isVoting || Boolean(post.deletedAt)"
            :aria-pressed="post.myVote === 'dislike'"
            :aria-label="`${$t('blog.dislike')} ${post.dislikeCount ?? 0}`"
            @click="submitVote('dislike')"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M17 14V2" />
              <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
            </svg>
            <span>{{ $t('blog.dislike') }}</span>
            <span class="vote-count">{{ post.dislikeCount ?? 0 }}</span>
          </button>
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
        </form>
      </div>

      <div v-show="!isEditing" class="blog-comments-workspace">
        <!-- 评论楼层 -->
        <h2 class="blog-comments-title">
          {{ $t('blog.comments') }}
        </h2>
        <ReplyList
          ref="commentListRef"
          :api="comments"
          :can-moderate="canModerate"
          :allow-reply-to="!post.commentsLocked"
          :allow-reactions="!post.commentsLocked"
          :query="{ sort: 'floor', order: 'asc' }"
          @reply-to="(reply) => (commentTarget = reply)"
        />

        <ReplyComposer
          v-if="!post.commentsLocked"
          permission="blog.comment"
          :reply-target="commentTarget"
          :reset-key="replyResetKey"
          :is-submitting="isCommenting"
          @cancel-reply="commentTarget = null"
          @submitted="submitComment"
        />
        <p v-else class="muted comments-readonly-note">
          {{ $t('blog.commentsReadOnly') }}
        </p>
      </div>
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
  flex-wrap: wrap;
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
.content-actions {
  justify-content: flex-end;
  flex-wrap: wrap;
  margin-left: auto;
  max-width: 100%;
}
.content-actions :deep(.editor-action) {
  --action-color: light-dark(#0369a1, #7dd3fc);
  --action-background: color-mix(
    in srgb,
    var(--action-color) 10%,
    var(--surface)
  );
  --action-border: color-mix(in srgb, var(--action-color) 30%, var(--surface));
  --button-hover-overlay: #38bdf81a;
  min-height: 34px;
  padding: 7px 12px;
  border: 1px solid var(--action-border);
  color: var(--action-color);
  background: var(--action-background);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 18px;
  white-space: nowrap;
}
.content-actions :deep(.editor-action--danger) {
  --action-color: light-dark(#be123c, #fda4af);
  --button-hover-overlay: #f43f5e1a;
}
.content-actions :deep(.editor-action--restore) {
  --action-color: light-dark(#15803d, #86efac);
  --button-hover-overlay: #22c55e1a;
}
.content-actions :deep(.editor-action--neutral) {
  --action-color: var(--text);
  --action-background: var(--surface);
  --action-border: var(--border);
}
.content-actions :deep(.editor-action--publish) {
  --action-color: #fff;
  --action-background: light-dark(#0284c7, #0369a1);
  --action-border: var(--action-background);
  --button-hover-overlay: #ffffff24;
}
.content-actions :deep(.reason-caret) {
  padding-inline: 6px;
  border-left: 0;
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

.blog-comments-title {
  margin-top: 8px;
}

.comments-readonly-note {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}

.blog-vote-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed color-mix(in srgb, currentColor 12%, transparent);
}

.blog-vote-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--border, #d1d5db);
  background: var(--surface, #ffffff);
  color: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}

.blog-vote-btn:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--primary, #2563eb) 45%, var(--border, #d1d5db));
  background: color-mix(in srgb, var(--primary, #2563eb) 8%, var(--surface, #ffffff));
}

.blog-vote-btn:disabled {
  opacity: 0.65;
  cursor: default;
}

.blog-vote-btn.active {
  border-color: rgba(22, 163, 74, 0.55);
  background: rgba(34, 197, 94, 0.14);
  color: #15803d;
}

.blog-vote-btn--dislike.active {
  border-color: rgba(220, 38, 38, 0.55);
  background: rgba(239, 68, 68, 0.14);
  color: #b91c1c;
}

.blog-vote-btn .vote-count {
  font-variant-numeric: tabular-nums;
}

:root[data-theme='dark'] .blog-vote-btn.active {
  color: #86efac;
  background: rgba(34, 197, 94, 0.2);
}

:root[data-theme='dark'] .blog-vote-btn--dislike.active {
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.2);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .blog-vote-btn.active {
    color: #86efac;
    background: rgba(34, 197, 94, 0.2);
  }

  :root:not([data-theme='light']) .blog-vote-btn--dislike.active {
    color: #fca5a5;
    background: rgba(239, 68, 68, 0.2);
  }
}
</style>
