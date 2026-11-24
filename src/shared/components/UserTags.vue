<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = withDefaults(
  defineProps<{
    role?: string
    tags?: readonly string[]
    showRole?: boolean
    compact?: boolean
  }>(),
  {
    role: undefined,
    tags: () => [],
    showRole: true,
    compact: false,
  },
)

const { t } = useI18n()

const roleBadge = computed(() => {
  if (!props.showRole) return null
  if (props.role === 'admin') {
    return {
      key: 'admin',
      label: t('adminUsers.roles.admin'),
    }
  }
  if (props.role === 'moderator') {
    return {
      key: 'moderator',
      label: t('adminUsers.roles.moderator'),
    }
  }
  return null
})

const normalizedTags = computed(() =>
  (props.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
)
</script>

<template>
  <span
    v-if="roleBadge || normalizedTags.length"
    class="user-tags"
    :class="{ compact }"
  >
    <span
      v-if="roleBadge"
      class="user-badge user-role-badge"
      :class="`role-${roleBadge.key}`"
    >
      {{ roleBadge.label }}
    </span>
    <span
      v-for="tag in normalizedTags"
      :key="tag"
      class="user-badge user-custom-tag"
    >
      {{ tag }}
    </span>
  </span>
</template>

<style scoped>
.user-tags {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  vertical-align: middle;
}

.user-badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.01em;
  white-space: nowrap;
  border: 1px solid transparent;
}

.user-tags.compact .user-badge {
  height: 18px;
  padding: 0 6px;
  font-size: 10.5px;
}

.user-role-badge.role-admin {
  color: #b45309;
  background: rgba(245, 158, 11, 0.14);
  border-color: rgba(245, 158, 11, 0.34);
}

.user-role-badge.role-moderator {
  color: #1d4ed8;
  background: rgba(59, 130, 246, 0.12);
  border-color: rgba(59, 130, 246, 0.3);
}

.user-custom-tag {
  color: var(--ink-muted, #4b5563);
  background: color-mix(in srgb, var(--ink, #111827) 6%, transparent);
  border-color: color-mix(in srgb, var(--ink, #111827) 14%, transparent);
}

:root[data-theme='dark'] .user-role-badge.role-admin {
  color: #fbbf24;
  background: rgba(245, 158, 11, 0.16);
  border-color: rgba(245, 158, 11, 0.38);
}

:root[data-theme='dark'] .user-role-badge.role-moderator {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.18);
  border-color: rgba(59, 130, 246, 0.36);
}

:root[data-theme='dark'] .user-custom-tag {
  color: #d1d5db;
  background: rgba(255, 255, 255, 0.08);
  border-color: rgba(255, 255, 255, 0.16);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .user-role-badge.role-admin {
    color: #fbbf24;
    background: rgba(245, 158, 11, 0.16);
    border-color: rgba(245, 158, 11, 0.38);
  }

  :root:not([data-theme='light']) .user-role-badge.role-moderator {
    color: #93c5fd;
    background: rgba(59, 130, 246, 0.18);
    border-color: rgba(59, 130, 246, 0.36);
  }

  :root:not([data-theme='light']) .user-custom-tag {
    color: #d1d5db;
    background: rgba(255, 255, 255, 0.08);
    border-color: rgba(255, 255, 255, 0.16);
  }
}
</style>
