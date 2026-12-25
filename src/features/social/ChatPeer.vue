<script setup lang="ts">
import { NTooltip } from 'naive-ui'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import UserIdentity from '../../shared/components/UserIdentity.vue'

const props = defineProps<{
  userId: string
  displayName?: string
  online: boolean
  link?: boolean
}>()
const { t } = useI18n()
const status = computed(() =>
  t(props.online ? 'social.online' : 'social.offline'),
)
</script>

<template>
  <span class="chat-peer">
    <NTooltip :delay="150" :show-arrow="false">
      <template #trigger>
        <span
          class="presence-dot"
          :class="{ online }"
          role="img"
          :aria-label="status"
        />
      </template>
      {{ status }}
    </NTooltip>
    <UserIdentity
      :user-id="userId"
      :display-name="displayName"
      :link="link"
      :tag="link ? 'span' : 'strong'"
      compact
    />
  </span>
</template>

<style scoped>
.chat-peer {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.presence-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #94a3b8;
}
.presence-dot.online {
  background: #22c55e;
}
.user-identity {
  flex-wrap: nowrap;
}
.chat-peer :deep(.user-identity-name) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
