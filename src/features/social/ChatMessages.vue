<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import zhEmojiDataUrl from 'emoji-picker-element-data/zh/cldr/data.json?url'
import enEmojiDataUrl from 'emoji-picker-element-data/en/emojibase/data.json?url'
import { NTooltip } from 'naive-ui'
import MessageAvatar from '../../shared/components/MessageAvatar.vue'
import { useTheme } from '../../shared/theme/useTheme'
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
      :emoji-data-source="locale.startsWith('zh') ? zhEmojiDataUrl : enEmojiDataUrl"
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
        v-for="message in timeline"
        :key="message.id"
        :slot="`message_${message.id}`"
        class="chat-message message-row"
        :class="{ 'own-message': message.senderId === currentUserId }"
      >
        <MessageAvatar
          :key="message.senderId"
          :user-id="message.senderId"
          :display-name="message.senderId === currentUserId ? currentUserName : peerName"
        />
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
<style scoped src="../../shared/components/message-bubble.css"></style>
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
  padding: 4px 8px;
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
