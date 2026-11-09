<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTheme } from '../../shared/theme/useTheme'
import MarkdownRenderer from '../../shared/components/MarkdownRenderer.vue'
import type { Message } from './api'

const props = defineProps<{
  messages: Message[]
  currentUserId: string
  peerId: string
  peerName: string
  conversationId?: string
  before: number | null
  loading: boolean
  height: string
}>()
const emit = defineEmits<{ older: [] }>()
const { t } = useI18n(),
  { isDark } = useTheme()
const ready = ref(false)
const hydrated = ref(false)
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})
onMounted(async () => {
  const { register } = await import('vue-advanced-chat')
  if (!customElements.get('vue-advanced-chat')) register()
  if (!disposed) {
    ready.value = true
    await nextTick()
    // The widget discovers native slots during its first prop update.
    if (!disposed) hydrated.value = true
  }
})
const roomId = computed(() => props.conversationId ?? `draft-${props.peerId}`)
const rooms = computed(() =>
  JSON.stringify([
    {
      roomId: roomId.value,
      roomName: props.peerName,
      users: [
        { _id: props.currentUserId, username: t('social.me') },
        { _id: props.peerId, username: props.peerName },
      ],
    },
  ]),
)
const ordered = computed(() =>
  [...props.messages].sort((a, b) => a.sequence - b.sequence),
)
const libraryMessages = computed(() =>
  !hydrated.value
    ? '[]'
    : JSON.stringify(
        ordered.value.map((item) => ({
          _id: item.id,
          // Markdown is rendered only through our sanitized native-slot content.
          content: '\u200b',
          senderId: item.senderId,
          username:
            item.senderId === props.currentUserId
              ? t('social.me')
              : props.peerName,
          date: new Date(item.createdAt).toLocaleDateString(),
          timestamp: new Date(item.createdAt).toLocaleTimeString(),
          disableActions: true,
          disableReactions: true,
        })),
      ),
)
const labels = computed(() =>
  JSON.stringify({
    ROOMS_EMPTY: t('common.empty'),
    ROOM_EMPTY: t('common.empty'),
    MESSAGES_EMPTY: t('social.noMessages'),
    NEW_MESSAGES: t('social.newMessages'),
    CONVERSATION_STARTED: t('social.conversationStarted'),
  }),
)
const styles = JSON.stringify({
  general: {
    color: 'var(--text)',
    background: 'var(--surface)',
    borderStyle: 'none',
  },
  content: { background: 'var(--surface)' },
})
const scrolling = JSON.stringify({
  send: { new: true, newAfterScrollUp: true },
  receive: { new: true, newAfterScrollUp: false },
})
function fetchMessages(event: Event) {
  const detail = (event as CustomEvent<[{ options?: { reset?: boolean } }]>)
    .detail?.[0]
  if (!detail?.options?.reset && props.before && !props.loading) emit('older')
}
</script>
<template>
  <div
    class="chat-history"
    :aria-busy="loading"
  >
    <button
      v-if="before"
      class="older-history"
      :disabled="loading"
      @click="emit('older')"
    >
      {{ $t('social.older') }}
    </button>
    <vue-advanced-chat
      v-if="ready"
      :current-user-id="currentUserId"
      :room-id="roomId"
      :rooms="rooms"
      :messages="libraryMessages"
      :messages-loaded="
        hydrated && !loading && (before === 0 || !messages.length)
      "
      :rooms-loaded="true"
      :show-rooms-list="false"
      :show-footer="false"
      :show-audio="false"
      :show-files="false"
      :show-emojis="false"
      :show-send-icon="false"
      :textarea-auto-focus="false"
      :room-info-enabled="false"
      :load-first-room="true"
      :single-room="true"
      :show-add-room="false"
      :show-reaction-emojis="false"
      :message-actions="'[]'"
      :message-selection-actions="'[]'"
      :room-actions="'[]'"
      :menu-actions="'[]'"
      :theme="isDark ? 'dark' : 'light'"
      :styles="styles"
      :text-messages="labels"
      :auto-scroll="scrolling"
      :height="height"
      @fetch-messages="fetchMessages"
    >
      <div
        slot="room-header"
        class="chat-toolbar"
      >
        <slot name="header" />
      </div>
      <article
        v-for="message in ordered"
        :key="message.id"
        :slot="`message_${message.id}`"
        class="chat-message"
        :class="{ 'own-message': message.senderId === currentUserId }"
      >
        <div class="message-heading">
          <RouterLink :to="`/users/${message.senderId}/profile`">
            {{
              message.senderId === currentUserId ? $t('social.me') : peerName
            }}
          </RouterLink><time>{{ new Date(message.createdAt).toLocaleString() }}</time>
        </div>
        <MarkdownRenderer :source="message.body" />
      </article>
      <span
        slot="messages-empty"
        class="muted"
      >{{
        $t('social.noMessages')
      }}</span>
    </vue-advanced-chat>
    <p
      v-else
      role="status"
    >
      {{ $t('common.loading') }}
    </p>
  </div>
</template>
<style scoped>
.chat-history {
  min-height: 200px;
  min-width: 0;
  overscroll-behavior: contain;
}
.chat-history > p {
  padding: 16px;
}
vue-advanced-chat {
  display: block;
  min-width: 0;
  --chat-message-bg: var(--surface-muted);
}
.chat-message {
  min-width: 0;
  overflow-wrap: anywhere;
  padding: 10px 14px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-muted);
}
.chat-toolbar {
  width: 100%;
  min-width: 0;
}
.message-heading {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
  font-size: 12px;
}
.message-heading time {
  font-size: 11px;
  color: var(--muted);
}
</style>
