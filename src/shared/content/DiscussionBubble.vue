<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import MessageAvatar from '../components/MessageAvatar.vue'

const props = defineProps<{
  post: { authorId: string; authorDisplayName?: string; createdAt: string }
}>()
const { locale } = useI18n()
const sentAt = computed(() => new Date(props.post.createdAt))
const briefTime = computed(() =>
  sentAt.value.toLocaleString(locale.value, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }),
)
</script>

<template>
  <article class="discussion-bubble message-row">
    <MessageAvatar
      :key="post.authorId"
      :user-id="post.authorId"
      :display-name="post.authorDisplayName"
    />
    <div class="message-bubble">
      <slot />
      <time
        :datetime="post.createdAt"
        :title="sentAt.toLocaleString(locale)"
      >{{ briefTime }}</time>
    </div>
  </article>
</template>

<style scoped src="../components/message-bubble.css"></style>
<style scoped>
.discussion-bubble {
  align-items: flex-start;
  margin-inline-start: calc(var(--reply-depth, 0) * 20px);
}
.message-bubble {
  flex: 1;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 6px 10px;
  padding: 10px 14px;
  border-radius: 4px 15px 15px;
  box-shadow: 0 1px 3px #0000001a;
}
.message-bubble::before {
  top: 0;
  bottom: auto;
  transform: scaleY(-1);
}
.message-bubble > :slotted(*) {
  grid-column: 1 / -1;
  min-width: 0;
}
.message-bubble > :slotted(.reply-reactions) {
  grid-column: 1;
  margin-top: 0;
}
time {
  grid-column: 2;
  align-self: end;
  color: var(--muted);
  font-size: 11px;
  white-space: nowrap;
}
.message-bubble :deep(.md-editor-preview > :first-child) {
  margin-top: 0;
}
.message-bubble :deep(.md-editor-preview > :last-child) {
  margin-bottom: 0;
}
.message-bubble :deep(.md-editor-preview) {
  font-size: 15px;
  line-height: 1.6;
}
@media (max-width: 760px) {
  .discussion-bubble {
    margin-inline-start: calc(min(var(--reply-depth, 0), 3) * 7px);
    gap: 8px;
  }
  .discussion-bubble .message-avatar {
    width: 30px;
    height: 30px;
  }
  .message-bubble {
    padding: 8px 10px;
  }
}
</style>
