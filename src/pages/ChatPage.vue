<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  chatApi,
  listenChat,
  type Conversation,
  type Message,
  type Page,
} from '../features/social/api'
import UserPicker from '../features/social/UserPicker.vue'
import ChatMessages from '../features/social/ChatMessages.vue'
import ChatPeer from '../features/social/ChatPeer.vue'
import { UUID_PATTERN } from '../shared/forms/validation'
import { mergeChatHistory } from '../features/social/chat-history'
import { useAuthStore } from '../features/auth/stores/auth'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { getApiErrorMessage } from '../shared/api/http'
import {
  dismissNotification,
  notify,
  useNotificationMessage,
} from '../shared/notifications/notifications'
const auth = useAuthStore(),
  route = useRoute(),
  router = useRouter()
const { t } = useI18n()
const thread = ref<HTMLElement>()
const handleHeight = 12
const splitHeight = ref(0)
const composerHeight = ref<number>()
// Reserve the upload row, two editor lines, toolbars and the send button.
const composerMin = ref(0)
const historyMax = computed(() =>
  Math.max(
    splitHeight.value - composerMin.value,
    Math.round(splitHeight.value / 3),
  ),
)
const historyMin = computed(() => Math.min(200, historyMax.value))
const historyHeight = computed(() =>
  clampHistory(splitHeight.value - (composerHeight.value ?? 300)),
)
watch(thread, (element, _, onCleanup) => {
  if (!element) return
  const observer = new ResizeObserver(([entry]) => {
    composerMin.value = Number.parseInt(
      getComputedStyle(element).getPropertyValue('--composer-min'),
    )
    splitHeight.value = Math.max(
      0,
      Math.floor(entry.contentRect.height) - handleHeight,
    )
  })
  observer.observe(element)
  onCleanup(() => observer.disconnect())
})
const splitDrag = ref<{
  pointerId: number
  startY: number
  startHistory: number
}>()
function clampHistory(value: number) {
  return Math.max(historyMin.value, Math.min(historyMax.value, value))
}
function setHistoryHeight(value: number) {
  composerHeight.value = splitHeight.value - clampHistory(value)
}
function beginSplitDrag(event: PointerEvent) {
  if (event.button !== 0) return
  splitDrag.value = {
    pointerId: event.pointerId,
    startY: event.clientY,
    startHistory: historyHeight.value,
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  event.preventDefault()
}
function moveSplitDrag(event: PointerEvent) {
  const drag = splitDrag.value
  if (!drag || drag.pointerId !== event.pointerId) return
  setHistoryHeight(drag.startHistory + event.clientY - drag.startY)
}
function endSplitDrag(event: PointerEvent) {
  if (splitDrag.value?.pointerId === event.pointerId)
    splitDrag.value = undefined
}
function keySplit(event: KeyboardEvent) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
  event.preventDefault()
  setHistoryHeight(historyHeight.value + (event.key === 'ArrowDown' ? 24 : -24))
}
const peer = ref(String(route.query.user ?? '')),
  current = ref<Conversation>(),
  conversations = ref<Page<Conversation>>()
const messages = ref<Message[]>([]),
  draft = ref(''),
  query = ref(''),
  appliedQuery = ref(''),
  before = ref<number | null>(null),
  loading = ref(false),
  sending = ref(false),
  offline = ref(false)
const error = useNotificationMessage('error')
const notificationPermission = ref(
  typeof window !== 'undefined' && 'Notification' in window
    ? Notification.permission
    : 'unsupported',
)
const canRequestNotifications = computed(
  () =>
    notificationPermission.value === 'default' &&
    window.isSecureContext &&
    'Notification' in window,
)
const visibleConversations = computed(
  () =>
    conversations.value?.items.filter(
      (item) => item.peerId !== auth.user?.id,
    ) ?? [],
)
const onlinePeers = ref(new Set<string>())
let presenceTimer: ReturnType<typeof setTimeout> | undefined
function setPresence(ids: string[]) {
  clearTimeout(presenceTimer)
  onlinePeers.value = new Set(ids)
  if (ids.length) {
    presenceTimer = setTimeout(() => onlinePeers.value.clear(), 50_000)
  }
}
const controller = new AbortController()
let stream: AbortController | undefined
let selectedRecipient = ''
let generation = 0,
  refreshRunning = false,
  refreshAgain = false
let pending: { peer: string; body: string; key: string } | undefined
let connectionNotice: number | undefined
const drafts = new Map<string, string>()
const handledNotices = new Set<string>()
function canShowChatNotification(userId: string) {
  return (
    auth.user?.id === userId &&
    !controller.signal.aborted &&
    (document.hidden || !document.hasFocus()) &&
    window.isSecureContext &&
    'Notification' in window &&
    Notification.permission === 'granted'
  )
}
async function enableNotifications() {
  if (!canRequestNotifications.value) return
  try {
    notificationPermission.value = await Notification.requestPermission()
  } catch {
    notificationPermission.value = Notification.permission
  }
}
async function handleChatNotice(notice: {
  conversationId: string
  sequence: number
}) {
  const userId = auth.user?.id
  if (!userId) return
  const key = `${notice.conversationId}:${notice.sequence}`
  if (handledNotices.has(key)) return
  handledNotices.add(key)
  if (handledNotices.size > 200)
    handledNotices.delete(handledNotices.values().next().value!)
  if (!canShowChatNotification(userId)) return
  try {
    const result = await chatApi.messages(
      notice.conversationId,
      notice.sequence + 1,
      '',
      1,
      controller.signal,
    )
    const message = result.items.find(
      (item) => item.sequence === notice.sequence,
    )
    if (!message || message.senderId === userId || !canShowChatNotification(userId))
      return
    const notification = new Notification(t('social.chatNotificationTitle'), {
      body: t('social.chatNotificationBody'),
      tag: `hsoj-chat-${notice.conversationId}-${notice.sequence}`,
    })
    notification.onclick = () => {
      window.focus()
      if (!controller.signal.aborted && auth.user?.id === userId)
        void router.replace({ query: { user: message.senderId } })
      notification.close()
    }
  } catch {
    // Notification lookup is best effort and must not affect the chat stream.
  }
}
onBeforeUnmount(() => {
  generation++
  controller.abort()
  stream?.abort()
  clearTimeout(presenceTimer)
  if (connectionNotice !== undefined) dismissNotification(connectionNotice)
})
async function loadConversations(page = conversations.value?.page ?? 1) {
  const result = await chatApi.conversations(page)
  if (controller.signal.aborted) return
  conversations.value = result
  const found = result.items.find((item) => item.peerId === peer.value)
  if (found) current.value = found
}
async function loadMessages(older = false) {
  const item = current.value
  if (!item) return
  const run = generation,
    q = appliedQuery.value
  loading.value = true
  try {
    const result = await chatApi.messages(
      item.id,
      older ? (before.value ?? 0) : 0,
      q,
    )
    if (
      run !== generation ||
      q !== appliedQuery.value ||
      controller.signal.aborted
    )
      return
    const merged = mergeChatHistory(
      messages.value,
      result.items,
      before.value,
      result.nextBefore,
      older,
      !q,
    )
    messages.value = merged.items
    before.value = merged.cursor
  } catch (cause) {
    if (run === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) loading.value = false
  }
}
async function selectPeer() {
  const run = ++generation
  current.value = undefined
  messages.value = []
  before.value = null
  query.value = ''
  appliedQuery.value = ''
  loading.value = false
  if (!peer.value || peer.value === auth.user?.id) {
    peer.value = ''
    return
  }
  loading.value = true
  try {
    const item = await chatApi.withPeer(peer.value)
    if (run !== generation || controller.signal.aborted) return
    current.value = item ?? undefined
    // The stream already watches every existing conversation.
    if (!item && selectedRecipient !== peer.value) connectChat(peer.value)
    await loadMessages()
  } catch (cause) {
    if (run === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) loading.value = false
  }
}
async function refresh() {
  if (refreshRunning) {
    refreshAgain = true
    return
  }
  refreshRunning = true
  try {
    do {
      refreshAgain = false
      await loadConversations()
      await loadMessages()
    } while (refreshAgain && !controller.signal.aborted)
  } catch (cause) {
    if (!controller.signal.aborted) error.value = getApiErrorMessage(cause)
  } finally {
    refreshRunning = false
  }
}
async function send() {
  if (sending.value || !peer.value || !draft.value.trim()) return
  error.value = ''
  const recipient = peer.value,
    body = draft.value,
    run = generation
  if (!pending || pending.peer !== recipient || pending.body !== body)
    pending = { peer: recipient, body, key: chatApi.messageKey() }
  sending.value = true
  try {
    const sent = await chatApi.send(recipient, body, pending.key)
    pending = undefined
    if (drafts.get(recipient) === body) drafts.delete(recipient)
    if (run !== generation || controller.signal.aborted) return
    if (draft.value === body) draft.value = ''
    if (!current.value)
      current.value = {
        id: sent.conversationId,
        peerId: recipient,
        peerName: '',
        lastSequence: sent.sequence,
        preview: body,
        updatedAt: sent.createdAt,
      }
    messages.value = [
      ...messages.value.filter((item) => item.id !== sent.id),
      sent,
    ]
    await loadConversations(1)
    await loadMessages()
  } catch (cause) {
    if (!controller.signal.aborted) error.value = getApiErrorMessage(cause)
  } finally {
    sending.value = false
  }
}
function search() {
  generation++
  appliedQuery.value = query.value.trim()
  messages.value = []
  before.value = null
  void loadMessages()
}
function chooseUser(id: string) {
  if (id === auth.user?.id) return
  void router.replace({ query: id ? { user: id } : {} })
}
watch(
  () => route.query.user,
  (value) => {
    drafts.set(peer.value, draft.value)
    peer.value = String(value ?? '')
    draft.value = drafts.get(peer.value) ?? ''
    void selectPeer()
  },
)
onMounted(() => {
  void refresh()
  void selectPeer()
  connectChat(peer.value)
})
function connectChat(recipient: string) {
  stream?.abort()
  stream = new AbortController()
  const { signal } = stream
  selectedRecipient = UUID_PATTERN.test(recipient) ? recipient : ''
  void listenChat(
    signal,
    () => void refresh(),
    (value) => {
      if (signal.aborted) return
      if (!value) setPresence([])
      if (!value && !offline.value)
        connectionNotice = notify(t('social.connectionError'), 'error')
      if (value && connectionNotice !== undefined) {
        dismissNotification(connectionNotice)
        connectionNotice = undefined
      }
      offline.value = !value
    },
    (notice) => void handleChatNotice(notice),
    { peerId: selectedRecipient, update: setPresence },
  )
}
</script>
<template>
  <section
    class="page chat-page"
    :aria-label="$t('nav.chat')"
  >
    <div
      class="card chat-layout"
      :class="{ 'has-peer': peer }"
    >
      <aside class="conversation-list">
        <UserPicker
          :model-value="peer"
          :selected-label="current?.peerName"
          :disabled="sending"
          :exclude-ids="auth.user ? [auth.user.id] : []"
          @update:model-value="chooseUser"
        />
        <div
          v-if="offline || canRequestNotifications"
          class="chat-actions"
        >
          <span
            v-if="offline"
            class="connection-state"
            role="status"
          >
            {{ $t('social.offline') }}
          </span>
          <button
            v-if="canRequestNotifications"
            type="button"
            @click="enableNotifications"
          >
            {{ $t('social.enableChatNotifications') }}
          </button>
        </div>
        <button
          v-for="item in visibleConversations"
          :key="item.id"
          class="conversation-row"
          :class="{ active: item.peerId === peer }"
          @click="chooseUser(item.peerId)"
        >
          <ChatPeer
            :user-id="item.peerId"
            :display-name="item.peerName"
            :online="onlinePeers.has(item.peerId)"
          />
          <span class="conversation-preview">{{ item.preview }}</span>
          <time>{{ new Date(item.updatedAt).toLocaleString() }}</time>
        </button>
        <p
          v-if="conversations && !visibleConversations.length"
          class="empty-conversations"
        >
          {{ $t('social.noConversations') }}
        </p>
        <PaginationBar
          v-if="conversations"
          :page="conversations.page"
          :pages="Math.ceil(conversations.total / conversations.pageSize)"
          :total="conversations.total"
          @update:page="loadConversations"
        />
      </aside>
      <div
        v-if="peer"
        ref="thread"
        class="chat-thread"
        :style="{ gridTemplateRows: `${historyHeight}px ${handleHeight}px minmax(0, 1fr)` }"
      >
        <ChatMessages
          :key="`${current?.id || peer}:${appliedQuery}:${messages[0]?.id ?? ''}`"
          :messages="messages"
          :current-user-id="auth.user?.id ?? ''"
          :current-user-name="auth.user?.displayName ?? ''"
          :peer-id="peer"
          :peer-name="current?.peerName || peer.slice(0, 8)"
          :conversation-id="current?.id"
          :before="before"
          :loading="loading"
          @older="loadMessages(true)"
        >
          <template #header>
            <header class="chat-heading">
              <ChatPeer
                :user-id="peer"
                :display-name="current?.peerName"
                :online="onlinePeers.has(peer)"
                link
              />
              <button
                v-if="before"
                class="older-history"
                type="button"
                :title="$t('social.older')"
                :aria-label="$t('social.older')"
                :disabled="loading"
                @click="loadMessages(true)"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <path d="M5 4h14M6 14l6-6 6 6M12 8v13" />
                </svg>
              </button>
              <form @submit.prevent="search">
                <input
                  v-model="query"
                  type="search"
                  :aria-label="$t('social.searchMessages')"
                  :placeholder="$t('social.searchMessages')"
                >
                <button
                  class="primary"
                  type="submit"
                >
                  {{ $t('common.search') }}
                </button>
              </form>
            </header>
          </template>
        </ChatMessages>
        <div
          class="chat-resize-handle"
          role="separator"
          aria-orientation="horizontal"
          :aria-label="$t('social.resizeChat')"
          :aria-valuemin="historyMin"
          :aria-valuemax="historyMax"
          :aria-valuenow="historyHeight"
          tabindex="0"
          @pointerdown="beginSplitDrag"
          @pointermove="moveSplitDrag"
          @pointerup="endSplitDrag"
          @pointercancel="endSplitDrag"
          @lostpointercapture="endSplitDrag"
          @keydown="keySplit"
        >
          <span />
        </div>
        <div class="chat-composer">
          <MarkdownEditor
            v-model="draft"
            height="100%"
          />
          <button
            class="primary send-message"
            :disabled="sending || !draft.trim() || peer === auth.user?.id"
            :aria-busy="sending || undefined"
            @click="send"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="m21.5 2.5-7 19-4-8-8-4zM10.5 13.5l11-11" />
            </svg>
            {{ $t('social.send') }}
          </button>
        </div>
      </div>
      <div
        v-else
        class="chat-empty"
      >
        {{ $t('social.chooseUser') }}
      </div>
    </div>
  </section>
</template>
<style scoped>
.chat-page,
.chat-layout {
  height: 100%;
}
.chat-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  padding: 0;
  overflow: clip;
}
.chat-empty {
  display: grid;
  place-items: center;
  padding: 20px;
  color: var(--muted);
}
.conversation-list {
  padding: 10px;
  border-right: 1px solid var(--border);
  overflow: auto;
  overscroll-behavior: contain;
}
.chat-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 6px;
  font-size: 12px;
}
.chat-actions button {
  padding: 2px 0;
  margin-left: auto;
  color: var(--primary);
  background: transparent;
  border: 0;
  cursor: pointer;
}
.chat-actions button:hover {
  text-decoration: underline;
}
.conversation-row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  text-align: left;
  width: 100%;
  padding: 12px 10px;
  border: 0;
  border-radius: 0;
  border-bottom: 1px solid var(--border);
  background: transparent;
}
.conversation-row.active {
  color: var(--primary);
}
.conversation-row {
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.conversation-row.active,
.conversation-row:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
.conversation-row:not(.active):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.empty-conversations {
  color: var(--muted);
  padding: 12px 8px;
}
.conversation-preview {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--muted);
}
time {
  color: var(--muted);
  font-size: 11px;
}
.chat-thread {
  --composer-min: 196px;
  padding: 0;
  min-width: 0;
  min-height: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}
.chat-resize-handle {
  display: grid;
  place-items: center;
  cursor: row-resize;
  touch-action: none;
  user-select: none;
}
.chat-resize-handle span {
  width: 42px;
  height: 3px;
  border-radius: 3px;
  background: var(--border);
}
.chat-resize-handle:hover span,
.chat-resize-handle:focus-visible span {
  background: var(--primary);
}
.chat-resize-handle:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.chat-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
  padding: 7px 12px;
  border-bottom: 1px solid var(--border);
}
.chat-heading form {
  display: flex;
  flex: 0 0 min(252px, 60%);
  min-width: 0;
  height: 30px;
  margin-left: auto;
  font-size: 13px;
}
.older-history {
  display: grid;
  place-items: center;
  padding: 4px;
  border: 0;
  color: var(--primary);
  background: transparent;
  border-radius: 4px;
  cursor: pointer;
}
.older-history:hover {
  background: var(--primary-soft);
}
.chat-heading input,
.chat-heading form button {
  height: 100%;
}
.chat-heading input {
  flex: 1;
  width: 0;
  min-width: 0;
  padding: 0 9px;
  border-right: 0;
  border-radius: 4px 0 0 4px;
}
.chat-heading input:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.chat-heading form button {
  flex: none;
  min-height: 0;
  padding: 0 12px;
  border-radius: 0 4px 4px 0;
  font-size: inherit;
}
.chat-composer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto minmax(0, 1fr);
  gap: 6px;
  min-height: 0;
  padding: 0 8px 8px;
}
.chat-composer .markdown-editor-shell {
  display: contents;
}
.chat-composer :deep(.md-editor) {
  grid-area: 2 / 1 / 3 / -1;
  min-height: 0;
}
.chat-composer :deep(.upload-field) {
  min-width: 0;
  max-height: 88px;
  overflow: auto;
}
.chat-composer :deep(.upload-row:has(.upload-pick)) {
  flex-wrap: nowrap;
}
.chat-composer :deep(.upload-submit) {
  flex: none;
  white-space: nowrap;
}
.chat-composer :deep(.upload-url) {
  min-width: 0;
  flex: 1 1 120px;
}
@media (max-height: 660px) {
  .chat-thread {
    --composer-min: 144px;
  }
  .chat-composer :deep(.md-editor-footer) {
    display: none;
  }
}
.send-message {
  grid-area: 1 / 2;
  align-self: start;
  min-height: 30px;
  padding: 0 16px;
  font-size: 13px;
}
.connection-state {
  font-size: 12px;
  color: var(--danger, #e5484d);
}
@media (max-width: 760px) {
  .chat-layout {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
  }
  .conversation-list {
    border-right: 0;
    border-bottom: 1px solid var(--border);
  }
  .chat-layout.has-peer {
    grid-template-rows: auto minmax(0, 1fr);
  }
  .has-peer .conversation-list {
    max-height: clamp(54px, 16dvh, 144px);
    padding: 6px 8px;
  }
  .has-peer .conversation-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 2px 8px;
    padding: 6px 10px;
  }
  .has-peer .conversation-row time {
    grid-area: 1 / 2;
  }
  .has-peer .conversation-preview {
    grid-column: 1 / -1;
  }
  .chat-heading {
    gap: 8px;
    padding: 6px 8px;
  }
  .chat-heading form button {
    padding-inline: 8px;
  }
  .send-message {
    padding-inline: 10px;
  }
}
@media (max-width: 440px) {
  .chat-composer :deep(.upload-row > :is(button, select)) {
    padding-inline: 4px;
  }
  .send-message svg {
    display: none;
  }
}
@media (max-height: 500px) and (min-width: 761px) {
  .chat-thread {
    --composer-min: 136px;
  }
}
@media (max-width: 760px) and (max-height: 720px) {
  .has-peer .conversation-list {
    max-height: 50px;
  }
}
</style>
