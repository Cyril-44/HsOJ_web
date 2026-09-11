<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { discussionApi, floorsApi } from '../features/discussion/api'
import type {
  Discussion,
  DiscussionRevision,
} from '../features/discussion/types'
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
const revisions = ref<DiscussionRevision[]>([])
const isLoading = ref(true)
const errorMessage = ref('')
const actionMessage = ref('')

const isEditing = ref(false)
const editTitle = ref('')
const editBody = ref('')
const isSaving = ref(false)
const editError = ref('')

const replyTarget = ref<Reply | null>(null)
const isReplying = ref(false)
const replyError = ref('')
const floorListRef = ref<InstanceType<typeof ReplyList> | null>(null)

const canModerate = computed(() => can('discussion.moderate'))
const isAuthor = computed(() => discussion.value?.authorId === auth.user?.id)
const isLocked = computed(() => discussion.value?.isLocked ?? false)

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await discussionApi.detail(discussionId.value)
    discussion.value = result.discussion
    revisions.value = result.revisions
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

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
  try {
    const result = await discussionApi.update(discussionId.value, {
      title: editTitle.value.trim(),
      body: editBody.value,
      reason: reason.trim() || undefined,
    })
    discussion.value = result.discussion
    revisions.value = result.revisions
    isEditing.value = false
    actionMessage.value = 'discussion.updated'
  } catch (error: unknown) {
    editError.value = getApiErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

async function retractThread(reason: string) {
  await run(() => discussionApi.retract(discussionId.value, reason), () => {
    if (discussion.value) discussion.value.deletedAt = new Date().toISOString()
    actionMessage.value = 'discussion.retracted'
  })
}

async function restoreThread(reason: string) {
  await run(
    () => discussionApi.restore(discussionId.value, reason),
    (result) => {
      discussion.value = result.discussion
      revisions.value = result.revisions
      actionMessage.value = 'discussion.restored'
    },
  )
}

async function restoreRevision(revisionId: string, reason: string) {
  await run(
    () => discussionApi.restoreRevision(discussionId.value, revisionId, reason),
    (result) => {
      discussion.value = result.discussion
      revisions.value = result.revisions
      actionMessage.value = 'discussion.revisionRestored'
    },
  )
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

async function moderate(state: 'published' | 'hidden' | 'removed', reason: string) {
  await run(
    () => discussionApi.moderate(discussionId.value, { state, reason }),
    (result) => {
      discussion.value = result.discussion
      actionMessage.value = 'discussion.moderated'
    },
  )
}

async function submitReply(payload: { body: string }) {
  isReplying.value = true
  replyError.value = ''
  try {
    await floors.value.create({
      parentId: replyTarget.value?.id,
      body: payload.body,
    })
    replyTarget.value = null
    await floorListRef.value?.reload()
  } catch (error: unknown) {
    replyError.value = getApiErrorMessage(error)
  } finally {
    isReplying.value = false
  }
}

/** 泛型 run：把 API 结果交给 apply 回调，统一错误与消息处理。 */
async function run<TResult>(
  action: () => Promise<TResult>,
  apply?: (result: TResult) => void,
) {
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    const result = await action()
    if (apply) apply(result)
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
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
      :to="domainPath('/discussions')"
    >
      ← {{ $t('discussion.title') }}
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

    <template v-else-if="discussion">
      <!-- OP -->
      <div class="card discussion-op">
        <div class="discussion-op-head">
          <h1>{{ discussion.title }}</h1>
          <span class="discussion-op-badges">
            <span
              v-if="discussion.isPinned"
              :title="$t('discussion.pinned')"
            >📌</span>
            <span
              v-if="discussion.isLocked"
              :title="$t('discussion.locked')"
            >🔒</span>
            <span
              v-if="discussion.moderationState !== 'published'"
              class="discussion-state-badge"
            >{{ $t(`moderation.${discussion.moderationState}`) }}</span>
          </span>
        </div>
        <p class="muted discussion-op-meta">
          <RouterLink :to="`/users/${discussion.authorId}/profile`">
            {{ $t('discussion.op') }}
          </RouterLink> ·
          {{ formatTime(discussion.createdAt) }} ·
          {{ $t('discussion.floorCount', { n: discussion.floorCount }) }}
        </p>
        <p
          v-if="discussion.deletedAt"
          class="error-message"
        >
          {{ $t('discussion.retractedNote') }}
        </p>

        <MarkdownRenderer :source="discussion.body" />

        <!-- 作者操作 -->
        <div
          v-if="isAuthor && !isEditing"
          class="discussion-toolbar"
        >
          <button
            class="secondary"
            type="button"
            @click="beginEdit"
          >
            {{ $t('common.edit') }}
          </button>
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
        <form
          v-if="isEditing"
          class="discussion-edit-form"
          @submit.prevent
        >
          <label>
            {{ $t('discussion.threadTitle') }}
            <input
              v-model="editTitle"
              maxlength="200"
            >
          </label>
          <label>
            {{ $t('discussion.opBody') }}
            <MarkdownEditor v-model="editBody" />
          </label>
          <p
            v-if="editError"
            class="error-message"
          >
            {{ editError.startsWith('discussion.') ? $t(editError) : editError }}
          </p>
          <div class="button-row">
            <ReasonAction
              :action-label="$t('common.save')"
              :auto-reason="$t('discussion.reasons.edit')"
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

      <!-- 版主操作 -->
      <PermissionGuard
        v-if="!isEditing"
        permission="discussion.moderate"
      >
        <div class="card discussion-moderation">
          <h2>{{ $t('discussion.moderation') }}</h2>
          <div class="discussion-moderation-actions">
            <ReasonAction
              :action-label="isLocked ? $t('discussion.unlock') : $t('discussion.lock')"
              :auto-reason="isLocked ? $t('discussion.reasons.unlock') : $t('discussion.reasons.lock')"
              button-class="secondary"
              @run="(reason) => setLocked(!isLocked, reason)"
            />
            <ReasonAction
              :action-label="discussion.isPinned ? $t('discussion.unpin') : $t('discussion.pin')"
              :auto-reason="discussion.isPinned ? $t('discussion.reasons.unpin') : $t('discussion.reasons.pin')"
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

      <!-- OP 修订历史 -->
      <details class="card discussion-revisions">
        <summary>{{ $t('discussion.revisionHistory') }}（{{ revisions.length }}）</summary>
        <div
          v-for="revision in revisions"
          :key="revision.id"
          class="discussion-revision-row"
        >
          <span class="mono">r{{ revision.revisionNo }}</span>
          <span class="muted">{{ formatTime(revision.createdAt) }}</span>
          <span class="muted discussion-revision-reason">{{ revision.reason || '—' }}</span>
          <ReasonAction
            v-if="revision.state !== 'active'"
            :action-label="$t('common.restore')"
            :auto-reason="$t('discussion.reasons.restoreRevision')"
            button-class="secondary"
            @run="(reason) => restoreRevision(revision.id, reason)"
          />
        </div>
      </details>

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

      <!-- 回帖框（被锁定/被暂停权限时自动降级） -->
      <p
        v-if="replyError"
        class="error-message"
      >
        {{ replyError }}
      </p>
      <div
        v-if="replyTarget"
        class="reply-target-banner"
      >
        <span>{{ $t('reply.replyingTo', { floor: replyTarget.floor }) }}</span>
        <button
          class="secondary-action"
          type="button"
          @click="replyTarget = null"
        >
          {{ $t('common.cancel') }}
        </button>
      </div>
      <ReplyComposer
        permission="discussion.reply"
        :reply-to-floor="replyTarget?.floor"
        :locked="isLocked"
        :is-submitting="isReplying"
        @submitted="submitReply"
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

.discussion-revisions summary {
  cursor: pointer;
}

.discussion-revision-row {
  display: grid;
  grid-template-columns: 48px 170px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
  font-size: 13px;
  border-top: 1px dashed color-mix(in srgb, currentColor 15%, transparent);
}

.discussion-floors-title {
  margin-top: 8px;
}

.reply-target-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
  background: color-mix(in srgb, #4c6ef5 10%, transparent);
}
</style>
