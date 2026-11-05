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
import { mergeChatHistory } from '../features/social/chat-history'
import { useAuthStore } from '../features/auth/stores/auth'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { dismissNotification, notify, useNotificationMessage } from '../shared/notifications/notifications'
const auth = useAuthStore(),
  route = useRoute(),
  router = useRouter()
const { t } = useI18n()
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
const visibleConversations = computed(
  () =>
    conversations.value?.items.filter(
      (item) => item.peerId !== auth.user?.id,
    ) ?? [],
)
const controller = new AbortController()
let generation = 0,
  refreshRunning = false,
  refreshAgain = false
let pending: { peer: string; body: string; key: string } | undefined
let connectionNotice: number | undefined
const drafts = new Map<string, string>()
onBeforeUnmount(() => {
  generation++
  controller.abort()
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
  void listenChat(
    controller.signal,
    () => void refresh(),
    (value) => {
      if (controller.signal.aborted) return
      if (!value && !offline.value) connectionNotice = notify(t('social.connectionError'), 'error')
      if (value && connectionNotice !== undefined) {
        dismissNotification(connectionNotice)
        connectionNotice = undefined
      }
      offline.value = !value
    },
  )
})
</script>
<template>
  <section class="page chat-page">
    <div class="page-heading">
      <h1>{{ $t('nav.chat') }}</h1>
      <span
        v-if="offline"
        class="connection-state"
        role="status"
        aria-live="polite"
      >{{ $t('social.offline') }}</span>
    </div>
    <div class="chat-layout">
      <aside class="card conversation-list">
        <UserPicker
          :model-value="peer"
          :selected-label="current?.peerName"
          :disabled="sending"
          :exclude-ids="auth.user ? [auth.user.id] : []"
          @update:model-value="chooseUser"
        />
        <button
          v-for="item in visibleConversations"
          :key="item.id"
          class="conversation-row"
          :class="{ active: item.peerId === peer }"
          @click="chooseUser(item.peerId)"
        >
          <strong>{{ item.peerName }}</strong><span>{{ item.preview }}</span><time>{{ new Date(item.updatedAt).toLocaleString() }}</time>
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
        class="card chat-thread"
      >
        <ChatMessages
          :key="`${current?.id || peer}:${appliedQuery}:${messages[0]?.id ?? ''}`"
          :messages="messages"
          :current-user-id="auth.user?.id ?? ''"
          :peer-id="peer"
          :peer-name="current?.peerName || peer.slice(0, 8)"
          :conversation-id="current?.id"
          :before="before"
          :loading="loading"
          @older="loadMessages(true)"
        >
          <template #header>
            <header class="chat-heading">
              <RouterLink :to="`/users/${peer}/profile`">
                {{ current?.peerName || peer.slice(0, 8) }}
              </RouterLink>
              <form @submit.prevent="search">
                <input
                  v-model="query"
                  type="search"
                  :aria-label="$t('social.searchMessages')"
                  :placeholder="$t('social.searchMessages')"
                ><button
                  class="primary"
                  type="submit"
                >
                  {{ $t('common.search') }}
                </button>
              </form>
            </header>
          </template>
        </ChatMessages>
        <div class="chat-composer">
          <MarkdownEditor
            v-model="draft"
            height="230px"
          /><button
            class="primary send-message"
            :disabled="sending || !draft.trim() || peer === auth.user?.id"
            @click="send"
          >
            {{ sending ? $t('common.loading') : $t('social.send') }}
          </button>
        </div>
      </div>
      <div
        v-else
        class="card chat-empty"
      >
        {{ $t('social.chooseUser') }}
      </div>
    </div>
  </section>
</template>
<style scoped>
.chat-layout {
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  gap: 12px;
  min-height: 70vh;
}
.conversation-list {
  padding: 10px;
  align-self: start;
  max-height: 80vh;
  overflow: auto;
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
.conversation-row span {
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
  padding: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.chat-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}
.chat-heading form {
  display: flex;
  gap: 6px;
}
.chat-heading input {
  width: 160px;
  min-width: 0;
}
.chat-composer {
  padding: 10px;
  border-top: 1px solid var(--border);
}
.send-message {
  display: block;
  margin: 8px 0 0 auto;
}
.connection-state {
  font-size: 12px;
  color: var(--danger, #e5484d);
}
@media (max-width: 760px) {
  .chat-layout {
    grid-template-columns: 1fr;
  }
  .conversation-list {
    max-height: 190px;
  }
  .chat-heading {
    flex-wrap: wrap;
  }
  .chat-heading form {
    flex: 1;
  }
  .chat-heading input {
    flex: 1;
  }
}
</style>
