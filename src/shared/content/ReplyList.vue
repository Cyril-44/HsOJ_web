<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useNotificationMessage } from '../notifications/notifications'
import MarkdownRenderer from '../components/MarkdownRenderer.vue'
import MarkdownEditor from '../components/MarkdownEditor.vue'
import ReasonAction from '../components/ReasonAction.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import SearchPanel from '../components/SearchPanel.vue'
import UserIdentity from '../components/UserIdentity.vue'
import DiscussionBubble from './DiscussionBubble.vue'
import ReplyReactions from './ReplyReactions.vue'
import { useAuthStore } from '../../features/auth/stores/auth'
import { getApiErrorMessage } from '../api/http'
import type { Reply, ReplyRevision } from './types'
import type { ReplyApi } from './reply-api'

const props = withDefaults(
  defineProps<{
    api: ReplyApi
    query?: { q?: string; sort?: 'floor' | 'createdAt'; order?: 'asc' | 'desc' }
    canModerate?: boolean
    bubbles?: boolean
    showFloorNumbers?: boolean
    showBulkThreadControls?: boolean
    allowReplyTo?: boolean
    allowReactions?: boolean
  }>(),
  {
    query: undefined,
    canModerate: false,
    bubbles: false,
    showFloorNumbers: true,
    showBulkThreadControls: false,
    allowReplyTo: true,
    allowReactions: true,
  },
)
const emit = defineEmits<{ 'reply-to': [reply: Reply]; changed: [] }>()
const auth = useAuthStore()
const items = ref<Reply[]>([])
const queryText = ref(props.query?.q ?? '')
const committedQuery = ref(props.query?.q ?? '')
const view = ref<'linear' | 'tree'>('linear')
const isLoading = ref(true)
const isLoadingMore = ref(false)
const busyReactions = ref<Record<string, string | null>>({})
const errorMessage = useNotificationMessage('error')
const actionError = useNotificationMessage('error')
const editingId = ref('')
const editBody = ref('')
const editingError = useNotificationMessage('error', true)
const revisionState = ref<
  Record<
    string,
    {
      current?: ReplyRevision
      selectedVersion: number
      cache: Record<number, ReplyRevision>
      requestedVersion?: number
      versionInput: string
      loading: boolean
      error: string
      requestId: number
    }
  >
>({})
const expanded = ref(new Set<string>())
const children = ref<Record<string, Reply[]>>({})
const childPages = ref<Record<string, number>>({})
const childTotals = ref<Record<string, number>>({})
const childLoading = ref(new Set<string>())
const restoringIds = ref(new Set<string>())
const restoreConfirmation = ref<InstanceType<typeof ConfirmDialog>>()
const pendingReplyRestore = shallowRef<{
  reply: Reply
  revision: ReplyRevision
  reason: string
  generation: number
  api: ReplyApi
}>()
const page = ref(1)
const total = ref(0)
const pageSize = ref(20)
let generation = 0
let bulkTraversal = 0
const isExpandingAll = ref(false)
const flatRows = computed(() => {
  const result: Array<{ reply: Reply; depth: number }> = []
  const seen = new Set<string>()
  const visit = (reply: Reply, depth: number) => {
    if (seen.has(reply.id)) return
    seen.add(reply.id)
    result.push({ reply, depth: Math.min(depth, 5) })
    if (view.value === 'tree' && expanded.value.has(reply.id)) {
      for (const child of children.value[reply.id] ?? [])
        visit(child, depth + 1)
    }
  }
  for (const item of items.value) visit(item, 0)
  return result
})
const hasMore = computed(() => page.value * pageSize.value < total.value)
function isOwn(reply: Reply) {
  return reply.authorId === auth.user?.id
}
function canManage(reply: Reply) {
  return isOwn(reply) || props.canModerate
}

async function load(nextPage = 1) {
  bulkTraversal++
  isExpandingAll.value = false
  const request = ++generation
  isLoading.value = true
  errorMessage.value = ''
  page.value = nextPage
  items.value = []
  total.value = 0
  isLoadingMore.value = false
  childLoading.value = new Set()
  expanded.value = new Set()
  children.value = {}
  childPages.value = {}
  childTotals.value = {}
  for (const state of Object.values(revisionState.value)) state.requestId++
  revisionState.value = {}
  pendingReplyRestore.value = undefined
  try {
    const result = await props.api.list({
      ...props.query,
      view: view.value,
      q: committedQuery.value || undefined,
      page: nextPage,
      pageSize: 20,
    })
    if (request !== generation) return
    items.value = result.items
    ensureRevisionStates(result.items)
    total.value = result.total ?? result.items.length
    page.value = result.page ?? nextPage
    pageSize.value = result.pageSize ?? 20
  } catch (cause) {
    if (request === generation) errorMessage.value = getApiErrorMessage(cause)
  } finally {
    if (request === generation) isLoading.value = false
  }
}
async function loadMore() {
  if (!hasMore.value || isLoadingMore.value) return
  const request = generation
  isLoadingMore.value = true
  try {
    const result = await props.api.list({
      ...props.query,
      view: view.value,
      q: committedQuery.value || undefined,
      page: page.value + 1,
      pageSize: 20,
    })
    if (request !== generation) return
    ensureRevisionStates(result.items)
    const ids = new Set(items.value.map((item) => item.id))
    items.value = [
      ...items.value,
      ...result.items.filter((item) => !ids.has(item.id)),
    ]
    page.value = result.page ?? page.value + 1
    total.value = result.total ?? total.value
  } catch (cause) {
    if (request === generation) errorMessage.value = getApiErrorMessage(cause)
  } finally {
    if (request === generation) isLoadingMore.value = false
  }
}
async function toggleChildren(reply: Reply) {
  if (view.value !== 'tree' || !reply.childCount) return
  const next = new Set(expanded.value)
  if (next.has(reply.id)) {
    next.delete(reply.id)
    expanded.value = next
    return
  }
  next.add(reply.id)
  expanded.value = next
  if (children.value[reply.id]) return
  await loadChildren(reply.id, 1)
}
function collapseAll() {
  bulkTraversal++
  isExpandingAll.value = false
  expanded.value = new Set()
}
async function expandAll() {
  if (view.value !== 'tree' || isLoading.value || isExpandingAll.value) return
  const traversal = ++bulkTraversal
  const requestGeneration = generation
  const api = props.api
  isExpandingAll.value = true
  const visited = new Set<string>()
  const active = () =>
    traversal === bulkTraversal &&
    requestGeneration === generation &&
    api === props.api &&
    view.value === 'tree'
  const visit = async (reply: Reply): Promise<void> => {
    if (!active() || visited.has(reply.id)) return
    visited.add(reply.id)
    if (!reply.childCount) return
    if (!expanded.value.has(reply.id))
      expanded.value = new Set([...expanded.value, reply.id])
    if (childLoading.value.has(reply.id)) return
    let pageNo = childPages.value[reply.id] ?? 0
    let loaded = children.value[reply.id]?.length ?? 0
    let totalCount = childTotals.value[reply.id] ?? reply.childCount
    while (active() && loaded < totalCount) {
      const before = loaded
      await loadChildren(reply.id, pageNo + 1)
      if (!active()) return
      pageNo = childPages.value[reply.id] ?? pageNo
      loaded = children.value[reply.id]?.length ?? loaded
      totalCount = childTotals.value[reply.id] ?? totalCount
      if (loaded <= before) return
    }
    for (const child of children.value[reply.id] ?? []) {
      if (!active()) return
      await visit(child)
    }
  }
  try {
    for (const root of items.value) {
      if (!active()) return
      await visit(root)
    }
  } finally {
    if (traversal === bulkTraversal) isExpandingAll.value = false
  }
}
async function loadChildren(parentId: string, nextPage = 1) {
  if (childLoading.value.has(parentId)) return
  const request = generation
  const api = props.api
  const pending = new Set(childLoading.value)
  pending.add(parentId)
  childLoading.value = pending
  try {
    const result = await api.list({
      ...props.query,
      view: 'tree',
      parentId,
      page: nextPage,
      pageSize: 20,
    })
    if (request !== generation || api !== props.api) return
    const previous = nextPage === 1 ? [] : (children.value[parentId] ?? [])
    ensureRevisionStates(result.items)
    const ids = new Set(previous.map((item) => item.id))
    children.value = {
      ...children.value,
      [parentId]: [
        ...previous,
        ...result.items.filter((item) => !ids.has(item.id)),
      ],
    }
    childPages.value = {
      ...childPages.value,
      [parentId]: result.page ?? nextPage,
    }
    childTotals.value = {
      ...childTotals.value,
      [parentId]: result.total ?? result.items.length,
    }
  } catch (cause) {
    if (request === generation && api === props.api)
      actionError.value = getApiErrorMessage(cause)
  } finally {
    if (request === generation) {
      const pending = new Set(childLoading.value)
      pending.delete(parentId)
      childLoading.value = pending
    }
  }
}
async function jumpTo(reply: Reply) {
  const request = generation
  const api = props.api
  let target = reply
  if (!flatRows.value.some((row) => row.reply.id === reply.id)) {
    try {
      target = await api.get(reply.id)
      if (request !== generation || api !== props.api) return
    } catch (cause) {
      if (request === generation && api === props.api)
        actionError.value = getApiErrorMessage(cause)
      return
    }
    items.value = [target, ...items.value]
    ensureRevisionStates([target])
  }
  if (view.value === 'tree' && target.parentId)
    expanded.value = new Set([...expanded.value, target.parentId])
  await nextTick()
  if (request !== generation || api !== props.api) return
  document
    .getElementById(`reply-${target.id}`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
function applySearch() {
  committedQuery.value = queryText.value.trim()
  void load(1)
}
watch(view, () => void load(1))
watch(
  () => props.api,
  () => void load(1),
)
watch(
  () => props.query,
  () => {
    queryText.value = props.query?.q ?? ''
    committedQuery.value = queryText.value
    void load(1)
  },
  { deep: true },
)
function beginEdit(reply: Reply) {
  const history = revisionState.value[reply.id]
  if (history) {
    history.requestId++
    history.loading = false
    history.requestedVersion = undefined
    history.current = undefined
    history.selectedVersion = reply.revisionNo
    history.versionInput = String(reply.revisionNo)
    history.error = ''
  }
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
    await load(page.value)
    emit('changed')
  } catch (cause) {
    editingError.value = getApiErrorMessage(cause)
  }
}
async function retract(reply: Reply, reason: string) {
  actionError.value = ''
  try {
    await props.api.remove(reply.id, reason)
    await load(page.value)
    emit('changed')
  } catch (cause) {
    actionError.value = getApiErrorMessage(cause)
  }
}
function stateFor(id: string) {
  return (revisionState.value[id] ??= {
    cache: {},
    selectedVersion: 0,
    versionInput: '',
    loading: false,
    error: '',
    requestId: 0,
  })
}
function ensureRevisionStates(replies: Reply[]) {
  for (const reply of replies) {
    if (reply.revisionNo <= 1 || revisionState.value[reply.id]) continue
    stateFor(reply.id).versionInput = String(reply.revisionNo)
    stateFor(reply.id).selectedVersion = reply.revisionNo
  }
}
async function inspectRevision(reply: Reply, version: number) {
  const state = stateFor(reply.id)
  if (!Number.isInteger(version) || version < 1 || version > reply.revisionNo) {
    state.requestId++
    state.loading = false
    state.error = 'reply.invalidRevision'
    state.versionInput = String(state.current?.revisionNo ?? reply.revisionNo)
    state.selectedVersion = state.current?.revisionNo ?? reply.revisionNo
    return
  }
  if (state.loading && state.requestedVersion === version) return
  if (!state.loading && state.current?.revisionNo === version) return
  if (version === reply.revisionNo) {
    state.requestId++
    state.current = undefined
    state.versionInput = String(version)
    state.selectedVersion = version
    state.error = ''
    state.loading = false
    return
  }
  const cached = state.cache[version]
  if (cached) {
    state.requestId++
    state.current = cached
    state.versionInput = String(version)
    state.selectedVersion = version
    state.error = ''
    state.loading = false
    return
  }
  const request = ++state.requestId
  state.requestedVersion = version
  state.loading = true
  state.error = ''
  try {
    const result = await props.api.revision(reply.id, version)
    if (request !== state.requestId) return
    state.current = result.revision
    state.cache[version] = result.revision
    state.versionInput = String(version)
    state.selectedVersion = version
  } catch (cause) {
    if (request === state.requestId) {
      state.error = getApiErrorMessage(cause)
      state.versionInput = String(state.selectedVersion)
    }
  } finally {
    if (request === state.requestId) {
      state.loading = false
      state.requestedVersion = undefined
    }
  }
}
async function navigateRevision(reply: Reply, delta: number) {
  const state = stateFor(reply.id)
  if (state.loading) return
  const current = Number(state.versionInput) || state.selectedVersion || reply.revisionNo
  const next = current + delta
  if (next >= 1 && next <= reply.revisionNo) await inspectRevision(reply, next)
}
async function restoreRevision(
  reply: Reply,
  revisionId: string,
  reason: string,
) {
  if (restoringIds.value.has(reply.id)) return
  const pending = new Set(restoringIds.value)
  pending.add(reply.id)
  restoringIds.value = pending
  actionError.value = ''
  try {
    await props.api.restoreRevision(reply.id, revisionId, reason)
    delete revisionState.value[reply.id]
    await load(page.value)
    emit('changed')
  } catch (cause) {
    actionError.value = getApiErrorMessage(cause)
  } finally {
    const active = new Set(restoringIds.value)
    active.delete(reply.id)
    restoringIds.value = active
  }
}
function requestReplyRestore(
  reply: Reply,
  revision: ReplyRevision,
  reason: string,
) {
  const history = revisionState.value[reply.id]
  if (
    !history ||
    history.loading ||
    history.current?.id !== revision.id ||
    revision.revisionNo === reply.revisionNo ||
    !canManage(reply) ||
    restoringIds.value.has(reply.id)
  )
    return
  const request = {
    reply,
    revision,
    reason,
    generation,
    api: props.api,
  }
  pendingReplyRestore.value = request
  void nextTick(() => {
    if (pendingReplyRestore.value === request) restoreConfirmation.value?.show()
  })
}
async function confirmReplyRestore() {
  const request = pendingReplyRestore.value
  pendingReplyRestore.value = undefined
  const current = request
    ? flatRows.value.find((row) => row.reply.id === request.reply.id)?.reply
    : undefined
  const history = request ? revisionState.value[request.reply.id] : undefined
  if (
    !request ||
    request.generation !== generation ||
    request.api !== props.api ||
    !current ||
    !canManage(current) ||
    !history ||
    history.loading ||
    history.current?.id !== request.revision.id ||
    request.revision.revisionNo === current.revisionNo
  )
    return
  await restoreRevision(current, request.revision.id, request.reason)
}
async function toggleReaction(reply: Reply, emoji: string, nextReacted: boolean) {
  if (!auth.isAuthenticated || !props.allowReactions || busyReactions.value[reply.id]) return
  busyReactions.value = { ...busyReactions.value, [reply.id]: emoji }
  actionError.value = ''
  try {
    const res = await props.api.setReaction(reply.id, emoji, nextReacted)
    reply.reactions = res.reactions ?? []
  } catch (cause) {
    actionError.value = getApiErrorMessage(cause)
  } finally {
    const nextBusy = { ...busyReactions.value }
    delete nextBusy[reply.id]
    busyReactions.value = nextBusy
  }
}
onMounted(() => void load())
onBeforeUnmount(() => {
  generation++
})
defineExpose({ reload: () => load(1) })
</script>

<template>
  <section class="reply-workspace">
    <div class="reply-controls">
      <SearchPanel
        embedded
        class="reply-search"
        role="search"
        @submit="applySearch"
      >
        <template #search>
          <input
            v-model="queryText"
            type="search"
            :placeholder="$t('reply.searchPlaceholder')"
            :aria-label="$t('reply.searchPlaceholder')"
          />
          <button type="submit" class="primary">
            {{ $t('common.search') }}
          </button>
        </template>
        <template #below>
          <div class="reply-view-row">
            <div
              class="reply-view-switch"
              role="group"
              :aria-label="$t('reply.viewMode')"
            >
              <button
                type="button"
                :aria-pressed="view === 'linear'"
                @click="view = 'linear'"
              >
                {{ $t('reply.linear') }}
              </button>
              <button
                type="button"
                :aria-pressed="view === 'tree'"
                @click="view = 'tree'"
              >
                {{ $t('reply.threaded') }}
              </button>
            </div>
            <div
              v-if="showBulkThreadControls && view === 'tree'"
              class="thread-bulk-controls"
              role="group"
              :aria-label="$t('reply.threadControls')"
            >
              <button
                type="button"
                class="secondary-action compact-action"
                :disabled="
                  isLoading ||
                  !items.length ||
                  isExpandingAll ||
                  childLoading.size > 0
                "
                :aria-busy="isExpandingAll"
                @click="expandAll"
              >
                {{ $t('reply.expandAll') }}
              </button>
              <button
                type="button"
                class="secondary-action compact-action"
                :disabled="!expanded.size && !isExpandingAll"
                @click="collapseAll"
              >
                {{ $t('reply.collapseAll') }}
              </button>
            </div>
          </div>
        </template>
      </SearchPanel>
    </div>
    <p v-if="errorMessage" class="error-message" role="alert">
      {{ errorMessage }}
      <button type="button" @click="load(page)">
        {{ $t('common.retry') }}
      </button>
    </p>
    <p v-if="actionError" class="error-message" role="alert">
      {{ actionError }}
    </p>
    <template v-if="isLoading && !flatRows.length" />
    <div v-else-if="!isLoading && !flatRows.length" class="card status-card">
      {{ $t('reply.noReplies') }}
    </div>
    <div v-else class="reply-list">
      <component
        :is="bubbles ? DiscussionBubble : 'article'"
        v-for="{ reply, depth } in flatRows"
        :id="`reply-${reply.id}`"
        :key="reply.id"
        v-bind="bubbles ? { post: reply } : {}"
        class="reply-item"
        :class="{ card: !bubbles, 'reply-item--retracted': reply.deletedAt }"
        :style="{ '--reply-depth': depth }"
      >
        <div class="reply-head">
          <button
            v-if="view === 'tree' && reply.childCount"
            class="thread-toggle"
            type="button"
            :aria-expanded="expanded.has(reply.id)"
            @click="toggleChildren(reply)"
          >
            {{ expanded.has(reply.id) ? '−' : '+' }} {{ reply.childCount }}
          </button>
          <span v-if="showFloorNumbers" class="reply-floor mono"
            >#{{ reply.floor }}</span
          >
          <button
            v-if="reply.parent"
            class="reply-parent mono"
            type="button"
            :title="$t('reply.parentFloor')"
            @click="
              jumpTo({
                ...reply,
                ...reply.parent,
                body: '',
                revisionNo: 1,
                state: 'active',
                createdAt: '',
                updatedAt: '',
                childCount: 0,
              })
            "
          >
            ↩ #{{ reply.parent.floor }} ·
            <UserIdentity
              :user-id="reply.parent.authorId"
              :display-name="reply.parent.authorDisplayName"
              :link="false"
              compact
            />
          </button>
          <UserIdentity
            class="reply-author"
            :user-id="reply.authorId"
            :display-name="reply.authorDisplayName ?? reply.authorId.slice(0, 8)"
            :role="reply.authorRole ?? 'user'"
            :tags="reply.authorTags ?? []"
            compact
          />
          <span
            v-if="!bubbles"
            class="muted reply-time"
          >{{ new Date(reply.createdAt).toLocaleString() }}</span>
          <span class="reply-actions-bar">
            <span
              v-if="reply.revisionNo > 1 && editingId !== reply.id"
              class="revision-pager"
              :aria-busy="revisionState[reply.id].loading"
            >
              <button
                type="button"
                class="revision-step"
                :aria-label="$t('contentHistory.previous')"
                @mousedown.prevent
                :aria-disabled="revisionState[reply.id].loading || Number(revisionState[reply.id].versionInput) <= 1"
                @click="navigateRevision(reply, -1)"
              >‹</button>
              <input
                v-model="revisionState[reply.id].versionInput"
                type="number"
                min="1"
                :max="reply.revisionNo"
                :readonly="revisionState[reply.id].loading"
                :aria-label="$t('reply.revisionNumber')"
                @blur="inspectRevision(reply, Number(revisionState[reply.id].versionInput))"
                @keydown.enter.prevent="inspectRevision(reply, Number(revisionState[reply.id].versionInput))"
              />
              <span class="muted">/ {{ reply.revisionNo }}</span>
              <button
                type="button"
                class="revision-step"
                :aria-label="$t('contentHistory.next')"
                @mousedown.prevent
                :aria-disabled="revisionState[reply.id].loading || Number(revisionState[reply.id].versionInput) >= reply.revisionNo"
                @click="navigateRevision(reply, 1)"
              >›</button>
            </span>
            <button
              v-if="isOwn(reply)"
              class="secondary-action compact-action"
              type="button"
              @click="beginEdit(reply)"
            >
              {{ $t('common.edit') }}
            </button>
            <button
              v-if="allowReplyTo"
              class="secondary-action compact-action"
              type="button"
              @click="emit('reply-to', reply)"
            >
              {{ $t('reply.replyTo') }}
            </button>
            <ReasonAction
              v-if="canManage(reply)"
              :action-label="$t('reply.retract')"
              :auto-reason="$t('reply.reasons.retract')"
              button-class="secondary-action compact-action compact-action--danger"
              @run="(reason) => retract(reply, reason)"
            />
          </span>
        </div>
        <div v-if="editingId === reply.id" class="reply-edit">
          <MarkdownEditor
            v-model="editBody"
            height="160px"
            :editor-id="`reply-edit-${reply.id}`"
          />
          <div class="reply-edit-actions">
            <ReasonAction
              :action-label="$t('common.save')"
              :auto-reason="$t('reply.reasons.edit')"
              button-class="primary"
              @run="saveEdit"
            /><button class="secondary" type="button" @click="cancelEdit">
              {{ $t('common.cancel') }}
            </button>
          </div>
        </div>
        <section
          v-else-if="reply.revisionNo > 1 && (revisionState[reply.id].current || revisionState[reply.id].loading || revisionState[reply.id].error)"
          class="reply-version"
          :aria-busy="revisionState[reply.id].loading"
        >
          <div class="revision-controls">
            <span v-if="revisionState[reply.id].current" class="muted">
              {{ $t('reply.revisionReadOnly') }}
            </span>
            <ReasonAction
              v-if="
                canManage(reply) &&
                revisionState[reply.id].current &&
                revisionState[reply.id].current!.revisionNo !== reply.revisionNo
              "
              :action-label="$t('common.restore')"
              :auto-reason="$t('reply.reasons.restoreRevision')"
              button-class="secondary-action compact-action"
              :disabled="
                restoringIds.has(reply.id) || revisionState[reply.id].loading
              "
              @run="
                (reason) =>
                  requestReplyRestore(
                    reply,
                    revisionState[reply.id].current!,
                    reason,
                  )
              "
            />
          </div>
          <p
            v-if="revisionState[reply.id].error"
            class="error-message"
            role="alert"
          >
            {{ revisionState[reply.id].error }}
          </p>
          <div
            class="reply-version-body"
            :inert="revisionState[reply.id].loading || undefined"
          >
            <MarkdownRenderer
              :source="revisionState[reply.id].current?.body ?? reply.body"
            />
          </div>
          <div
            v-if="revisionState[reply.id].loading"
            class="reply-loading-mask"
            role="status"
            aria-busy="true"
          />
        </section>
        <MarkdownRenderer v-else :source="reply.body" />
        <ReplyReactions
          v-if="!reply.deletedAt"
          :reactions="reply.reactions"
          :disabled="!allowReactions || !auth.isAuthenticated"
          :busy-emoji="busyReactions[reply.id] ?? null"
          @toggle="(emoji, nextReacted) => toggleReaction(reply, emoji, nextReacted)"
        />
        <p v-if="reply.deletedAt" class="muted">
          {{ $t('reply.retractedNote') }}
        </p>
        <button
          v-if="
            view === 'tree' &&
            expanded.has(reply.id) &&
            children[reply.id]?.length &&
            (childPages[reply.id] ?? 1) * 20 < (childTotals[reply.id] ?? 0)
          "
          class="secondary"
          type="button"
          :disabled="childLoading.has(reply.id)"
          @click="loadChildren(reply.id, (childPages[reply.id] ?? 1) + 1)"
        >
          {{ $t('common.loadMore') }}
        </button>
      </component>
      <button
        v-if="hasMore"
        class="secondary"
        type="button"
        :disabled="isLoadingMore"
        :aria-busy="isLoadingMore || undefined"
        @click="loadMore"
      >
        {{ $t('common.loadMore') }}
      </button>
    </div>
    <ConfirmDialog
      v-if="pendingReplyRestore"
      ref="restoreConfirmation"
      :title="$t('common.restore')"
      :message="
        $t('reply.restoreConfirm', {
          revisionNo: pendingReplyRestore.revision.revisionNo,
        })
      "
      @confirm="confirmReplyRestore"
      @cancel="pendingReplyRestore = undefined"
    />
  </section>
</template>

<style scoped>
.reply-workspace {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.reply-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.reply-search {
  flex: 1;
  min-width: min(100%, 260px);
}
.reply-view-switch {
  display: flex;
  border-bottom: 1px solid var(--border);
}
.reply-view-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  flex-wrap: wrap;
}
.thread-bulk-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.reply-view-switch button {
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--muted);
  padding: 9px 12px;
  border-bottom: 2px solid transparent;
}
.reply-view-switch button[aria-pressed='true'] {
  color: var(--primary);
  border-bottom-color: var(--primary);
}
.reply-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.reply-item.card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  margin-left: calc(min(var(--reply-depth), 5) * 18px);
  border-left: 3px solid color-mix(in srgb, var(--primary) 25%, var(--border));
}
.reply-item--retracted {
  opacity: 0.65;
}
.reply-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
}
.discussion-bubble .reply-head {
  gap: 4px 10px;
}
.discussion-bubble .reply-floor {
  color: var(--muted);
}
.discussion-bubble .reply-parent {
  border: 0;
  border-left: 2px solid var(--primary);
  border-radius: 3px;
  background: color-mix(in srgb, var(--primary) 9%, transparent);
  color: var(--primary);
  opacity: 1;
  padding: 3px 7px;
  max-width: 100%;
  flex-wrap: wrap;
}
.reply-floor {
  font-weight: 700;
}
.reply-parent {
  font-size: 12px;
  opacity: 0.8;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  background: transparent;
  color: inherit;
}
.reply-actions-bar {
  display: inline-flex;
  min-width: 0;
  gap: 6px;
  margin-left: auto;
  align-items: center;
  flex-wrap: wrap;
}
.reply-actions-bar :deep(.compact-action),
.revision-controls :deep(.compact-action) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 25px;
  padding: 3px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-raised);
  color: var(--text);
  font-size: 12px;
  line-height: 1.2;
  text-align: center;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}
.reply-actions-bar :deep(.compact-action:hover),
.revision-controls :deep(.compact-action:hover) {
  border-color: color-mix(in srgb, var(--primary) 40%, var(--border));
  background: color-mix(in srgb, var(--surface-raised) 88%, var(--primary));
}
.reply-actions-bar :deep(.compact-action:focus-visible),
.revision-controls :deep(.compact-action:focus-visible) {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.reply-item :deep(.markdown-body > div > :first-child) {
  margin-top: 0;
}
.reply-item :deep(.markdown-body > div > :last-child) {
  margin-bottom: 0;
}
.revision-pager {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  white-space: nowrap;
}
.revision-pager input {
  width: 48px;
  padding: 3px 4px;
  text-align: center;
}
.revision-step {
  min-width: 26px;
  padding: 2px 5px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  line-height: 1.2;
}
.revision-step:hover:not([aria-disabled='true']) {
  background: var(--surface-raised, var(--surface));
}
.revision-step[aria-disabled='true'] {
  opacity: 0.5;
  cursor: default;
}
.revision-step[aria-disabled='true']:hover {
  background: transparent;
}
.reply-actions-bar :deep(.compact-action--danger) {
  border-color: color-mix(
    in srgb,
    light-dark(#be123c, #fda4af) 40%,
    var(--border)
  );
  background: color-mix(
    in srgb,
    light-dark(#be123c, #fda4af) 9%,
    var(--surface-raised)
  );
  color: light-dark(#be123c, #fda4af);
}
.reply-actions-bar :deep(.compact-action--danger:hover) {
  border-color: light-dark(#be123c, #fda4af);
  background: color-mix(
    in srgb,
    light-dark(#be123c, #fda4af) 16%,
    var(--surface-raised)
  );
}
.reply-edit,
.reply-version {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.reply-edit-actions,
.revision-controls {
  display: flex;
  gap: 4px;
  align-items: center;
  flex-wrap: wrap;
}
.reply-version { gap: 4px; }
.reply-loading-mask {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  background: color-mix(in srgb, var(--surface) 76%, transparent);
  backdrop-filter: blur(3px);
  border-radius: var(--radius);
}
.thread-toggle {
  border: 0;
  background: var(--primary-soft);
  color: var(--primary);
  border-radius: 999px;
  min-width: 32px;
  padding: 3px 8px;
}
@media (max-width: 650px) {
  .reply-item.card {
    margin-left: calc(min(var(--reply-depth), 3) * 8px);
    padding: 10px;
  }
  .reply-actions-bar {
    margin-left: auto;
    min-width: 0;
    max-width: 100%;
    flex-wrap: wrap;
  }
  .revision-pager {
    align-items: center;
  }
}
</style>
