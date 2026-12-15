<script lang="ts">
import { computed, effectScope, onScopeDispose } from 'vue'
import { useAvatarImage } from '../../features/file/useAvatarImage'
import { useUserNames } from '../user-names/useUserNames'

// A thread can contain many messages from the same author. Keep one image
// resource alive only while at least one of their messages is mounted.
function createAuthor(userId: string) {
  const scope = effectScope(true)
  const { resolveIdentity } = useUserNames()
  const resource = scope.run(() => {
    const identity = computed(() => resolveIdentity(userId))
    const avatar = useAvatarImage(() => identity.value?.avatarUrl)
    return { identity, ...avatar }
  })!
  return { scope, resource, references: 0 }
}
const authors = new Map<string, ReturnType<typeof createAuthor>>()

function useAuthor(userId: string) {
  const author = authors.get(userId) ?? createAuthor(userId)
  authors.set(userId, author)
  author.references++
  onScopeDispose(() => {
    if (--author.references > 0) return
    authors.delete(userId)
    author.scope.stop()
  })
  return author.resource
}
</script>

<script setup lang="ts">
const props = defineProps<{ userId: string; displayName?: string }>()
const { identity, imageUrl, handleImageError } = useAuthor(props.userId)
const name = computed(
  () =>
    identity.value?.displayName?.trim() ||
    props.displayName?.trim() ||
    props.userId.slice(0, 8),
)
</script>

<template>
  <RouterLink
    class="message-avatar"
    :to="`/users/${userId}/profile`"
    :aria-label="name"
    :title="name"
  >
    <img
      v-if="imageUrl"
      :src="imageUrl"
      alt=""
      referrerpolicy="no-referrer"
      @error="handleImageError"
    >
    <span v-else>{{ Array.from(name)[0]?.toLocaleUpperCase() }}</span>
  </RouterLink>
</template>

<style scoped>
.message-avatar {
  flex: none;
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--avatar-background, #137f86);
  font-size: 14px;
  font-weight: 600;
  color: white;
}
.message-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
