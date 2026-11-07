<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { discussionApi, floorsApi } from '../features/discussion/api'
import type { Discussion } from '../features/discussion/types'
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
 * 讨论帖详情（贴吧模式）：OP + 楼层列表 + 回帖。
 * - 作者：编辑 OP（新不可变修订）、撤回/恢复；
 * - 版主（discussion.moderate）：锁定/解锁、置顶/取消、强制隐藏/移除/恢复发布；
 * - 修订历史：查看 + 一键恢复（历史永不被改写）；
 * - 楼层：ReplyList + ReplyComposer，回复某楼时带 parentId。
 */
const route = useRoute()
const auth = useAuthStore()
const { domainPath, can } = useDomain()

const discussionId = computed(() => String(route.params.id ?? ''))
const floors = computed(() => floorsApi(discussionId.value))

const discussion = ref<Discussion | null>(null)
usePageTitle(() => discussion.value?.title)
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

const replyTarget = ref<Reply | null>(null)
const isReplying = ref(false)
const replyError = useNotificationMessage('error')
const floorListRef = ref<InstanceType<typeof ReplyList> | null>(null)

const canModerate = computed(() => can('discussion.moderate'))
const isAuthor = computed(() => discussion.value?.authorId === auth.user?.id)
const isLocked = computed(() => discussion.value?.isLocked ?? false)
let loadGeneration = 0

async function load(resource = discussionId.value) {
  const request = ++loadGeneration
  isLoading.value = true
  errorMessage.value = ''
  discussion.value = null
  historyOpen.value = false
  isRestoringHistory.value = false
  isEditing.value = false
  editTitle.value = ''
  editBody.value = ''
  isSaving.value = false
  editError.value = ''
  replyError.value = ''
  actionMessage.value = ''
  replyTarget.value = null
  isReplying.value = false
  try {
    const result = await discussionApi.detail(resource)
    if (request !== loadGeneration || resource !== discussionId.value) return
    discussion.value = result.discussion
  } catch (error: unknown) {
    if (request === loadGeneration)
      errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (request === loadGeneration) isLoading.value = false
  }
}
watch(discussionId, (resource) => void load(resource), {
  immediate: true,
  flush: 'sync',
})

function beginEdit() {
  if (!discussion.value) return
  isEditing.value = true
  editTitle.value = discussion.value.title
  editBody.value = discussion.value.body
  editError.value = ''
}

async function saveEdit(reason: string) {
  if (!editTitle.value.trim() || !editBody.value.trim()) {
    editError.value = 'discussion.formRequired'
    return
  }
  isSaving.value = true
  const resource = discussionId.value
  const request = loadGeneration
  try {
    const result = await discussionApi.update(resource, {
      title: editTitle.value.trim(),
      body: editBody.value,
      reason: reason.trim() || undefined,
    })
    if (request !== loadGeneration || resource !== discussionId.value) return
    discussion.value = result.discussion
    isEditing.value = false
    actionMessage.value = 'discussion.updated'
  } catch (error: unknown) {
    if (request === loadGeneration) editError.value = getApiErrorMessage(error)
  } finally {
    if (request === loadGeneration) isSaving.value = false
  }
}

async function retractThread(reason: string) {
  await run(
    () => discussionApi.retract(discussionId.value, reason),
    () => {
      if (discussion.value)
        discussion.value.deletedAt = new Date().toISOString()
      actionMessage.value = 'discussion.retracted'
    },
  )
}

async function restoreThread(reason: string) {
  await run(
    () => discussionApi.restore(discussionId.value, reason),
    (result) => {
      discussion.value = result.discussion
      actionMessage.value = 'discussion.restored'
    },
  )
}

async function restoreRevision(revisionId: string, reason: string) {
  if (isRestoringHistory.value) return
  isRestoringHistory.value = true
  try {
    await run(
      () =>
        discussionApi.restoreRevision(discussionId.value, revisionId, reason),
      (result) => {
        discussion.value = result.discussion
        actionMessage.value = 'discussion.revisionRestored'
      },
    )
  } finally {
    isRestoringHistory.value = false
  }
}

async function setLocked(locked: boolean, reason: string) {
  await run(
    () => discussionApi.lock(discussionId.value, { locked, reason }),
    (result) => {
      discussion.value = result.discussion
      actionMessage.value = locked ? 'discussion.locked' : 'discussion.unlocked'
    },
  )
}

async function setPinned(pinned: boolean, reason: string) {
  await run(
    () => discussionApi.pin(discussionId.value, { pinned, reason }),
    (result) => {
      discussion.value = result.discussion
      actionMessage.value = pinned ? 'discussion.pinned' : 'discussion.unpinned'
    },
  )
}

async function moderate(
  state: 'published' | 'hidden' | 'removed',
  reason: string,
) {
  await run(
    () => discussionApi.moderate(discussionId.value, { state, reason }),
    (result) => {
      discussion.value = result.discussion
      actionMessage.value = 'discussion.moderated'
    },
  )
}

async function submitReply(payload: { body: string; parentId?: string }) {
  const resource = discussionId.value
  const request = loadGeneration
  const api = floorsApi(resource)
  isReplying.value = true
  replyError.value = ''
  try {
    await api.create({
      parentId: payload.parentId,
      body: payload.body,
    })
    if (request !== loadGeneration || resource !== discussionId.value) return
    replyTarget.value = null
    await floorListRef.value?.reload()
    replyResetKey.value++
  } catch (error: unknown) {
    if (request === loadGeneration) replyError.value = getApiErrorMessage(error)
  } finally {
    if (request === loadGeneration) isReplying.value = false
  }
}

const historyPage = (page: number) =>
  discussionApi.revisionsPage(discussionId.value, page)
const historyRevision = async (revisionNo: number) =>
  (await discussionApi.revision(discussionId.value, revisionNo)).revision

/** 泛型 run：把 API 结果交给 apply 回调，统一错误与消息处理。 */
async function run<TResult>(
  action: () => Promise<TResult>,
  apply?: (result: TResult) => void,
) {
  const resource = discussionId.value
  const request = loadGeneration
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    const result = await action()
    if (request !== loadGeneration || resource !== discussionId.value) return
    if (apply) apply(result)
  } catch (error: unknown) {
    if (request === loadGeneration)
      errorMessage.value = getApiErrorMessage(error)
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}
</script>

<template>
  <section class="page">
    <RouterLink class="back-link" :to="domainPath('/discussions')">
      ← {{ $t('discussion.title') }}
    </RouterLink>

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>

    <template v-else-if="discussion">
      <div class="content-actionbar">
        <span class="content-tabs"
          ><RouterLink :to="domainPath('/discussions')">{{
            $t('discussion.title')
          }}</RouterLink
          ><span aria-hidden="true">/</span
          ><strong>{{ $t('discussion.floors') }}</strong></span
        >
        <div class="content-actions">
          <button type="button" class="secondary" @click="historyOpen = true">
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
      <!-- OP -->
      <div class="card discussion-op">
        <div class="discussion-op-head">
          <h1>{{ discussion.title }}</h1>
          <span class="discussion-op-badges">
            <span v-if="discussion.isPinned" :title="$t('discussion.pinned')"
              >📌</span
            >
            <span v-if="discussion.isLocked" :title="$t('discussion.locked')"
              >🔒</span
            >
            <span
              v-if="discussion.moderationState !== 'published'"
              class="discussion-state-badge"
              >{{ $t(`moderation.${discussion.moderationState}`) }}</span
            >
          </span>
        </div>
        <p class="muted discussion-op-meta">
          <RouterLink :to="`/users/${discussion.authorId}/profile`">
            {{ $t('discussion.op') }}
          </RouterLink>
          · {{ formatTime(discussion.createdAt) }} ·
          {{ $t('discussion.floorCount', { n: discussion.floorCount }) }}
        </p>
        <p v-if="discussion.deletedAt" class="error-message">
          {{ $t('discussion.retractedNote') }}
        </p>

        <MarkdownRenderer :source="discussion.body" />

        <!-- 作者操作 -->
        <div v-if="isAuthor && !isEditing" class="discussion-toolbar">
          <ReasonAction
            v-if="!discussion.deletedAt"
            :action-label="$t('discussion.retract')"
            :auto-reason="$t('discussion.reasons.retract')"
            button-class="secondary"
            @run="retractThread"
          />
          <ReasonAction
            v-else
            :action-label="$t('common.restore')"
            :auto-reason="$t('discussion.reasons.restore')"
            button-class="secondary"
            @run="restoreThread"
          />
        </div>

        <!-- OP 编辑表单 -->
        <form v-if="isEditing" class="discussion-edit-form" @submit.prevent>
          <label>
            {{ $t('discussion.threadTitle') }}
            <input v-model="editTitle" maxlength="200" />
          </label>
          <div class="editor-field">
            <div class="field-label">
              {{ $t('discussion.opBody') }}
            </div>
            <MarkdownEditor v-model="editBody" />
          </div>

          <div class="button-row">
            <ReasonAction
              :action-label="$t('common.save')"
              :auto-reason="$t('discussion.reasons.edit')"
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

      <!-- 版主操作 -->
      <PermissionGuard v-if="!isEditing" permission="discussion.moderate">
        <div class="card discussion-moderation">
          <h2>{{ $t('discussion.moderation') }}</h2>
          <div class="discussion-moderation-actions">
            <ReasonAction
              :action-label="
                isLocked ? $t('discussion.unlock') : $t('discussion.lock')
              "
              :auto-reason="
                isLocked
                  ? $t('discussion.reasons.unlock')
                  : $t('discussion.reasons.lock')
              "
              button-class="secondary"
              @run="(reason) => setLocked(!isLocked, reason)"
            />
            <ReasonAction
              :action-label="
                discussion.isPinned
                  ? $t('discussion.unpin')
                  : $t('discussion.pin')
              "
              :auto-reason="
                discussion.isPinned
                  ? $t('discussion.reasons.unpin')
                  : $t('discussion.reasons.pin')
              "
              button-class="secondary"
              @run="(reason) => setPinned(!discussion!.isPinned, reason)"
            />
            <ReasonAction
              v-if="discussion.moderationState !== 'hidden'"
              :action-label="$t('moderation.hide')"
              :auto-reason="$t('discussion.reasons.hide')"
              button-class="secondary"
              @run="(reason) => moderate('hidden', reason)"
            />
            <ReasonAction
              v-if="discussion.moderationState !== 'removed'"
              :action-label="$t('moderation.remove')"
              :auto-reason="$t('discussion.reasons.remove')"
              button-class="secondary"
              @run="(reason) => moderate('removed', reason)"
            />
            <ReasonAction
              v-if="discussion.moderationState !== 'published'"
              :action-label="$t('moderation.publish')"
              :auto-reason="$t('discussion.reasons.publish')"
              button-class="secondary"
              @run="(reason) => moderate('published', reason)"
            />
          </div>
        </div>
        <template #fallback>
          <span />
        </template>
      </PermissionGuard>

      <!-- 楼层 -->
      <h2 class="discussion-floors-title">
        {{ $t('discussion.floors') }}
      </h2>
      <ReplyList
        ref="floorListRef"
        :api="floors"
        :can-moderate="canModerate"
        :query="{ sort: 'floor', order: 'asc' }"
        @reply-to="(reply) => (replyTarget = reply)"
      />

      <!-- 回帖框（被锁定/被暂停权限时自动降级；回复某楼自动带引用与 parentId） -->

      <ReplyComposer
        permission="discussion.reply"
        :reply-target="replyTarget"
        :locked="isLocked"
        :reset-key="replyResetKey"
        :is-submitting="isReplying"
        @cancel-reply="replyTarget = null"
        @submitted="submitReply"
      />
      <ContentHistoryDrawer
        :resource-key="discussionId"
        :open="historyOpen"
        :title="$t('contentHistory.title')"
        :current-version="discussion.revisionNo"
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
.discussion-op {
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

.discussion-op-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.discussion-op-badges {
  display: inline-flex;
  gap: 4px;
  font-size: 16px;
}

.discussion-state-badge {
  font-size: 13px;
  color: #b8860b;
}

.discussion-op-meta {
  font-size: 13px;
}

.discussion-toolbar {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  border-top: 1px solid color-mix(in srgb, currentColor 10%, transparent);
  padding-top: 10px;
}

.discussion-edit-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.discussion-edit-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}

.discussion-moderation-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.discussion-floors-title {
  margin-top: 8px;
}
</style>
