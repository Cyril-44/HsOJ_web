<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import MarkdownRenderer from '../components/MarkdownRenderer.vue'
import MarkdownEditor from '../components/MarkdownEditor.vue'
import ReasonAction from '../components/ReasonAction.vue'
import { useAuthStore } from '../../features/auth/stores/auth'
import { getApiErrorMessage } from '../api/http'
import type { Reply, ReplyRevision } from './types'
import type { ReplyApi } from './reply-api'

/**
 * 楼层/评论列表（讨论楼层与博客评论共用）。
 *
 * - 贴吧模式：楼层号、回复某楼（emit 给父级驱动 ReplyComposer）。
 * - 作者：行内编辑（新不可变修订）、撤回（原因必填）。
 * - 版主/作者：修订历史查看 + 一键恢复历史修订。
 * - 不感知具体端点：通过 ReplyApi 适配器注入（评论 vs 楼层）。
 */
const props = withDefaults(
  defineProps<{
    api: ReplyApi
    /** 页面级查询（搜索词/排序等），变更时由父级重置 items。 */
    query?: { q?: string; sort?: 'floor' | 'createdAt'; order?: 'asc' | 'desc' }
    canModerate?: boolean
    showFloorNumbers?: boolean
  }>(),
  { query: undefined, canModerate: false, showFloorNumbers: true },
)

const emit = defineEmits<{
  /** 用户点击某楼的「回复」按钮。 */
  'reply-to': [reply: Reply]
  changed: []
}>()

const auth = useAuthStore()

const items = ref<Reply[]>([])
const nextCursor = ref('')
const isLoading = ref(true)
const isLoadingMore = ref(false)
const errorMessage = ref('')

const editingId = ref('')
const editBody = ref('')
const editingError = ref('')
const revisionsOf = ref<Record<string, ReplyRevision[]>>({})
const actionError = ref('')

const hasMore = computed(() => nextCursor.value !== '')

/** id → 楼层号映射：为带 parentId 的回复显示「↩ #N」回指（尽力匹配当前页）。 */
const floorById = computed(() => {
  const map = new Map<string, number>()
  for (const item of items.value) map.set(item.id, item.floor)
  return map
})

function parentFloorOf(reply: Reply): number | null {
  if (!reply.parentId) return null
  return floorById.value.get(reply.parentId) ?? null
}

function isOwn(reply: Reply): boolean {
  return reply.authorId === auth.user?.id
}

function canManage(reply: Reply): boolean {
  return isOwn(reply) || props.canModerate
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    const result = await props.api.list({
      ...props.query,
      limit: 20,
    })
    items.value = result.items
    nextCursor.value = result.nextCursor ?? ''
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function loadMore() {
  if (!nextCursor.value) return
  isLoadingMore.value = true
  try {
    const result = await props.api.list({
      ...props.query,
      limit: 20,
      cursor: nextCursor.value,
    })
    items.value = [...items.value, ...result.items]
    nextCursor.value = result.nextCursor ?? ''
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoadingMore.value = false
  }
}

function beginEdit(reply: Reply) {
  editingId.value = reply.id
  editBody.value = reply.body
  editingError.value = ''
}

function cancelEdit() {
  editingId.value = ''
  editBody.value = ''
  editingError.value = ''
}

async function saveEdit(reason: string) {
  if (!editBody.value.trim()) {
    editingError.value = 'reply.emptyBody'
    return
  }
  try {
    await props.api.update(editingId.value, {
      body: editBody.value.trim(),
      reason: reason.trim() || undefined,
    })
    cancelEdit()
    await load()
    emit('changed')
  } catch (error: unknown) {
    editingError.value = getApiErrorMessage(error)
  }
}

async function retract(reply: Reply, reason: string) {
  actionError.value = ''
  try {
    await props.api.remove(reply.id, reason)
    await load()
    emit('changed')
  } catch (error: unknown) {
    actionError.value = getApiErrorMessage(error)
  }
}

async function toggleRevisions(reply: Reply) {
  if (revisionsOf.value[reply.id]) {
    delete revisionsOf.value[reply.id]
    return
  }
  try {
    const result = await props.api.revisions(reply.id)
    revisionsOf.value[reply.id] = result.items
  } catch (error: unknown) {
    actionError.value = getApiErrorMessage(error)
  }
}

async function restoreRevision(reply: Reply, revisionId: string, reason: string) {
  actionError.value = ''
  try {
    await props.api.restoreRevision(reply.id, revisionId, reason)
    await load()
    emit('changed')
  } catch (error: unknown) {
    actionError.value = getApiErrorMessage(error)
  }
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

onMounted(load)

defineExpose({ reload: load })
</script>

<template>
  <div class="reply-list">
    <p
      v-if="errorMessage"
      class="error-message"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionError"
      class="error-message"
    >
      {{ actionError }}
    </p>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <div
      v-else-if="items.length === 0"
      class="card status-card"
    >
      {{ $t('reply.noReplies') }}
    </div>

    <template v-else>
      <div
        v-for="reply in items"
        :key="reply.id"
        class="card reply-item"
        :class="{ 'reply-item--retracted': reply.deletedAt }"
      >
        <div class="reply-head">
          <span
            v-if="showFloorNumbers"
            class="reply-floor mono"
          >#{{ reply.floor }}</span>
          <span
            v-if="parentFloorOf(reply) !== null"
            class="reply-parent mono"
            :title="$t('reply.parentFloor')"
          >↩ #{{ parentFloorOf(reply) }}</span>
          <RouterLink
            class="reply-author"
            :to="`/users/${reply.authorId}/profile`"
          >
            {{ reply.authorDisplayName ?? reply.authorId.slice(0, 8) }}
          </RouterLink>
          <span class="muted reply-time">{{ formatTime(reply.createdAt) }}</span>
          <span
            v-if="reply.revisionNo > 1"
            class="muted"
          >· {{ $t('reply.edited', { n: reply.revisionNo }) }}</span>
          <span class="reply-actions-bar">
            <button
              v-if="isOwn(reply)"
              class="secondary-action"
              type="button"
              @click="beginEdit(reply)"
            >
              {{ $t('common.edit') }}
            </button>
            <button
              class="secondary-action"
              type="button"
              @click="emit('reply-to', reply)"
            >
              {{ $t('reply.replyTo') }}
            </button>
            <button
              class="secondary-action"
              type="button"
              @click="toggleRevisions(reply)"
            >
              {{ $t('reply.revisions') }}
            </button>
            <ReasonAction
              v-if="canManage(reply)"
              :action-label="$t('reply.retract')"
              :auto-reason="$t('reply.reasons.retract')"
              button-class="secondary"
              @run="(reason) => retract(reply, reason)"
            />
          </span>
        </div>

        <!-- 行内编辑（Markdown） -->
        <div
          v-if="editingId === reply.id"
          class="reply-edit"
        >
          <MarkdownEditor
            v-model="editBody"
            height="160px"
            :editor-id="`reply-edit-${reply.id}`"
          />
          <p
            v-if="editingError"
            class="error-message"
          >
            {{ $t(editingError) }}
          </p>
          <div class="reply-edit-actions">
            <ReasonAction
              :action-label="$t('common.save')"
              :auto-reason="$t('reply.reasons.edit')"
              button-class="primary"
              @run="saveEdit"
            />
            <button
              class="secondary"
              type="button"
              @click="cancelEdit"
            >
              {{ $t('common.cancel') }}
            </button>
          </div>
        </div>

        <MarkdownRenderer
          v-else
          :source="reply.body"
        />

        <!-- 已撤回占位 -->
        <p
          v-if="reply.deletedAt"
          class="muted reply-retracted-note"
        >
          {{ $t('reply.retractedNote') }}
        </p>

        <!-- 修订历史 + 恢复 -->
        <details
          v-if="revisionsOf[reply.id]"
          class="reply-revisions"
        >
          <summary>{{ $t('reply.revisionHistory') }}</summary>
          <div
            v-for="revision in revisionsOf[reply.id]"
            :key="revision.id"
            class="reply-revision-row"
          >
            <span class="mono">r{{ revision.revisionNo }}</span>
            <span class="muted">{{ formatTime(revision.createdAt) }}</span>
            <span class="muted reply-revision-reason">{{ revision.reason || '—' }}</span>
            <ReasonAction
              v-if="revision.state !== 'active'"
              :action-label="$t('common.restore')"
              :auto-reason="$t('reply.reasons.restoreRevision')"
              button-class="secondary"
              @run="(reason) => restoreRevision(reply, revision.id, reason)"
            />
          </div>
        </details>
      </div>

      <button
        v-if="hasMore"
        class="secondary"
        type="button"
        :disabled="isLoadingMore"
        @click="loadMore"
      >
        {{ $t('common.loadMore') }}
      </button>
    </template>
  </div>
</template>

<style scoped>
.reply-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.reply-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reply-item--retracted {
  opacity: 0.6;
}

.reply-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
}

.reply-floor {
  font-weight: 700;
}

.reply-parent {
  font-size: 12px;
  opacity: 0.65;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
}

.reply-author {
  font-weight: 600;
}

.reply-time {
  font-size: 12px;
}

.reply-actions-bar {
  display: inline-flex;
  gap: 6px;
  margin-left: auto;
  align-items: center;
}

.reply-edit {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reply-edit-actions {
  display: flex;
  gap: 8px;
}

.reply-retracted-note {
  font-size: 13px;
}

.reply-revisions summary {
  cursor: pointer;
  font-size: 13px;
}

.reply-revision-row {
  display: grid;
  grid-template-columns: 48px 160px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 6px 0;
  font-size: 13px;
  border-top: 1px dashed color-mix(in srgb, currentColor 15%, transparent);
}
</style>
