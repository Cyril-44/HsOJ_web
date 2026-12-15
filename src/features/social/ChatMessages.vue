<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { NTooltip } from 'naive-ui'
import { useAvatarImage } from '../file/useAvatarImage'
import { useTheme } from '../../shared/theme/useTheme'
import { useUserNames } from '../../shared/user-names/useUserNames'
import MarkdownRenderer from '../../shared/components/MarkdownRenderer.vue'
import { chatTimeline } from './chat-history'
import type { Message } from './api'

const props = defineProps<{
  messages: Message[]
  currentUserId: string
  currentUserName: string
  peerId: string
  peerName: string
  conversationId?: string
  before: number | null
  loading: boolean
}>()
const emit = defineEmits<{ older: [] }>()
const { t, locale } = useI18n(),
  { isDark } = useTheme()
const { resolveIdentity } = useUserNames()
function useParticipant(id: () => string, name: () => string) {
  const identity = computed(() =>
    props.messages.length ? resolveIdentity(id()) : null,
  )
  const { imageUrl, handleImageError } = useAvatarImage(
    () => identity.value?.avatarUrl,
  )
  return computed(() => {
    const label = identity.value?.displayName || name()
    return {
      label,
      initial: Array.from(label.trim())[0]?.toLocaleUpperCase() ?? '?',
      image: imageUrl.value,
      handleImageError,
    }
  })
}
const self = useParticipant(
  () => props.currentUserId,
  () => props.currentUserName,
)
const peer = useParticipant(
  () => props.peerId,
  () => props.peerName,
)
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
const timeline = computed(() => chatTimeline(props.messages, locale.value))
const rows = computed(() =>
  timeline.value.map((message) => ({
    ...message,
    author: message.senderId === props.currentUserId ? self.value : peer.value,
  })),
)
const libraryMessages = computed(() =>
  !hydrated.value
    ? '[]'
    : JSON.stringify(
        timeline.value.map((item) => ({
          _id: item.id,
          // Markdown is rendered only through our sanitized native-slot content.
          content: '\u200b',
          senderId: item.senderId,
          username:
            item.senderId === props.currentUserId
              ? t('social.me')
              : props.peerName,
          date: item.groupTime,
          timestamp: item.fullTime,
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
    CONVERSATION_STARTED: '',
  }),
)
const styles = JSON.stringify({
  general: {
    color: 'var(--text)',
    background: 'var(--surface)',
    borderStyle: 'none',
  },
  container: { borderRadius: '0', boxShadow: 'none' },
  header: { background: 'var(--surface)' },
  content: { background: 'color-mix(in srgb, var(--primary) 6%, var(--surface))' },
  message: {
    backgroundDate: 'transparent',
    colorDate: 'var(--muted)',
    colorStarted: 'var(--muted)',
  },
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
      :show-new-messages-divider="false"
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
      height="100%"
      @fetch-messages="fetchMessages"
    >
      <div
        slot="room-header"
        class="chat-toolbar"
      >
        <slot name="header" />
      </div>
      <article
        v-for="message in rows"
        :key="message.id"
        :slot="`message_${message.id}`"
        class="chat-message"
        :class="{ 'own-message': message.senderId === currentUserId }"
      >
        <RouterLink
          class="message-avatar"
          :to="`/users/${message.senderId}/profile`"
          :title="message.author.label"
          :aria-label="message.author.label"
        >
          <img
            v-if="message.author.image"
            :src="message.author.image"
            alt=""
            referrerpolicy="no-referrer"
            @error="message.author.handleImageError"
          >
          <span v-else>{{ message.author.initial }}</span>
        </RouterLink>
        <NTooltip
          :delay="180"
          :show-arrow="false"
        >
          <template #trigger>
            <div class="message-bubble">
              <MarkdownRenderer :source="message.body" />
            </div>
          </template>
          <time
            class="message-time"
            :datetime="message.createdAt"
          >{{ message.fullTime }}</time>
        </NTooltip>
      </article>
      <span
        slot="messages-empty"
        class="muted"
      >{{
        $t('social.noMessages')
      }}</span>
    </vue-advanced-chat>
  </div>
</template>
<style scoped>
.chat-history {
  min-height: 0;
  min-width: 0;
  overscroll-behavior: contain;
}
vue-advanced-chat {
  display: block;
  height: 100%;
  min-width: 0;
}
.chat-message {
  --bubble: var(--surface-raised);
  display: flex;
  align-items: flex-end;
  gap: 10px;
  max-width: 100%;
  min-width: 0;
  padding: 4px 8px;
}
.own-message {
  --bubble: color-mix(in srgb, var(--primary) 20%, var(--surface));
  flex-direction: row-reverse;
}
.message-avatar {
  flex: none;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  overflow: hidden;
  background: #137f86;
  font-size: 14px;
  font-weight: 600;
  color: white;
}
.own-message .message-avatar {
  background: #326ac2;
}
.message-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.message-bubble {
  position: relative;
  min-width: 0;
  padding: 8px 13px;
  border-radius: 15px 15px 15px 4px;
  background: var(--bubble);
  color: var(--text);
  box-shadow: 0 1px 2px #00000017;
  overflow-wrap: anywhere;
}
.own-message .message-bubble {
  border-radius: 15px 15px 4px;
}
.message-bubble::before {
  content: '';
  position: absolute;
  bottom: 0;
  left: -7px;
  width: 12px;
  height: 14px;
  background: var(--bubble);
  clip-path: path('M 0 14 Q 7 11 7 0 L 12 0 L 12 14 Z');
}
.own-message .message-bubble::before {
  left: auto;
  right: -7px;
  transform: scaleX(-1);
}
.message-bubble :deep(.md-editor-preview) {
  font-size: 14px;
  line-height: 1.55;
}
.message-bubble :deep(.md-editor-preview > :first-child) {
  margin-top: 0;
}
.message-bubble :deep(.md-editor-preview > :last-child) {
  margin-bottom: 0;
}
.chat-toolbar {
  width: 100%;
  min-width: 0;
}
</style>
