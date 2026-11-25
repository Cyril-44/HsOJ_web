<script setup lang="ts">
import { computed } from 'vue'
import AvatarImage from '../../features/file/AvatarImage.vue'
import UserTags from './UserTags.vue'
import { useUserNames } from '../user-names/useUserNames'

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

const props = withDefaults(
  defineProps<{
    userId?: string | null
    displayName?: string | null
    role?: string | null
    tags?: readonly string[] | null
    avatarUrl?: string | null
    showAvatar?: boolean
    avatarSize?: number
    link?: boolean
    compact?: boolean
    tag?: 'span' | 'strong' | 'h1' | 'h2'
    fallbackLabel?: string
    showTags?: boolean
  }>(),
  {
    userId: undefined,
    displayName: undefined,
    role: undefined,
    tags: undefined,
    avatarUrl: undefined,
    showAvatar: false,
    avatarSize: 24,
    link: true,
    compact: false,
    tag: 'span',
    fallbackLabel: undefined,
    showTags: true,
  },
)

const userNamesApi = useUserNames()

const hasValidUserId = computed(
  () => Boolean(props.userId && props.userId !== NIL_UUID),
)

const resolvedIdentity = computed(() => {
  if (!hasValidUserId.value || !props.userId) return null
  const needsProfile =
    props.displayName === undefined ||
    props.role === undefined ||
    props.tags === undefined ||
    (props.showAvatar && props.avatarUrl === undefined)
  if (!needsProfile) return null
  return userNamesApi.resolveIdentity?.(props.userId) ?? null
})

const resolvedName = computed(() => {
  const direct = props.displayName?.trim()
  if (direct) return direct
  const cachedName =
    resolvedIdentity.value?.displayName?.trim() ||
    (hasValidUserId.value ? userNamesApi.resolve?.(props.userId)?.trim() : '')
  if (cachedName) return cachedName
  const fallback = props.fallbackLabel?.trim()
  if (fallback) return fallback
  if (hasValidUserId.value && props.userId) return props.userId.slice(0, 8)
  return '—'
})

const resolvedRole = computed(
  () => props.role ?? resolvedIdentity.value?.role ?? 'user',
)

const resolvedTags = computed(
  () => props.tags ?? resolvedIdentity.value?.tags ?? [],
)

const resolvedAvatarUrl = computed(
  () => props.avatarUrl ?? resolvedIdentity.value?.avatarUrl ?? '',
)

const roleClass = computed(() => {
  if (resolvedRole.value === 'admin') return 'role-admin'
  if (resolvedRole.value === 'moderator') return 'role-moderator'
  return ''
})

const initialChar = computed(
  () => resolvedName.value.trim().slice(0, 1).toLocaleUpperCase() || '?',
)
</script>

<template>
  <span class="user-identity" :class="{ compact }">
    <span
      v-if="showAvatar"
      class="user-identity-avatar"
      :style="{ width: `${avatarSize}px`, height: `${avatarSize}px` }"
      aria-hidden="true"
    >
      <AvatarImage
        v-if="resolvedAvatarUrl"
        :source="resolvedAvatarUrl"
        class="user-identity-avatar-img"
        alt=""
      >
        <span class="user-identity-avatar-fallback">{{ initialChar }}</span>
      </AvatarImage>
      <span v-else class="user-identity-avatar-fallback">{{ initialChar }}</span>
    </span>

    <RouterLink
      v-if="link && hasValidUserId && userId"
      class="user-identity-name user-identity-link"
      :class="[roleClass, { 'is-heading': tag === 'h1' || tag === 'h2' }]"
      :to="`/users/${userId}/profile`"
      :title="resolvedName"
    >
      {{ resolvedName }}
    </RouterLink>
    <component
      :is="tag"
      v-else
      class="user-identity-name"
      :class="[roleClass, { 'is-heading': tag === 'h1' || tag === 'h2' }]"
      :title="resolvedName"
    >
      {{ resolvedName }}
    </component>

    <UserTags
      v-if="showTags && resolvedTags.length"
      :tags="resolvedTags"
      :compact="compact"
    />
  </span>
</template>

<style scoped>
.user-identity {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  min-width: 0;
  vertical-align: middle;
}

.user-identity.compact {
  gap: 4px;
}

.user-identity-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  border-radius: 999px;
  overflow: hidden;
  background: color-mix(in srgb, var(--primary, #2563eb) 14%, transparent);
  color: var(--primary, #1d4ed8);
  font-size: 12px;
  font-weight: 700;
}

.user-identity-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.user-identity-avatar-fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  line-height: 1;
}

.user-identity-name {
  margin: 0;
  color: inherit;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.user-identity-link:hover {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.user-identity-name.role-admin {
  color: #dc2626;
  font-weight: 600;
}

.user-identity-link.role-admin:hover {
  color: #b91c1c;
}

.user-identity-name.role-moderator {
  color: #b7791f;
  font-weight: 600;
}

.user-identity-link.role-moderator:hover {
  color: #975a16;
}

:root[data-theme='dark'] .user-identity-name.role-admin {
  color: #f87171;
}

:root[data-theme='dark'] .user-identity-link.role-admin:hover {
  color: #fca5a5;
}

:root[data-theme='dark'] .user-identity-name.role-moderator {
  color: #facc15;
}

:root[data-theme='dark'] .user-identity-link.role-moderator:hover {
  color: #fde047;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .user-identity-name.role-admin {
    color: #f87171;
  }

  :root:not([data-theme='light']) .user-identity-link.role-admin:hover {
    color: #fca5a5;
  }

  :root:not([data-theme='light']) .user-identity-name.role-moderator {
    color: #facc15;
  }

  :root:not([data-theme='light']) .user-identity-link.role-moderator:hover {
    color: #fde047;
  }
}
</style>
