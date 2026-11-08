<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import IconButton from '../../../shared/components/IconButton.vue'
import ResourceGrantsPanel from '../../problem/components/ProblemGrantsPanel.vue'
import ContestInvitations from './ContestInvitations.vue'
const props = defineProps<{
  open: boolean
  contestId: string
  ownerId: string
  scopeAction?: boolean
  scopeReason?: string
}>()
const emit = defineEmits<{ close: []; updated: [] }>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>(),
  panel = ref<InstanceType<typeof ResourceGrantsPanel>>()
const tab = ref('acl')
watch(
  () => props.open,
  async (open) => {
    if (open) {
      tab.value = 'acl'
      await nextTick()
      dialog.value?.showModal()
      if (props.scopeAction && props.scopeReason)
        await panel.value?.changeScope(props.scopeReason)
    } else dialog.value?.close()
  },
  { immediate: true },
)
</script>
<template>
  <dialog
    ref="dialog"
    class="contest-access-dialog"
    :aria-label="t('contest.access.title')"
    @cancel.prevent="emit('close')"
  >
    <header>
      <h2>{{ t('contest.access.title') }}</h2>
      <IconButton @click="emit('close')" />
    </header>
    <nav
      role="tablist"
      :aria-label="t('contest.access.title')"
    >
      <button
        role="tab"
        :aria-selected="tab === 'acl'"
        :class="{ active: tab === 'acl' }"
        @click="tab = 'acl'"
      >
        {{ t('contest.access.rules') }}
      </button><button
        role="tab"
        :aria-selected="tab === 'invitations'"
        :class="{ active: tab === 'invitations' }"
        @click="tab = 'invitations'"
      >
        {{ t('contest.access.invitations') }}
      </button>
    </nav>
    <div class="access-body">
      <ResourceGrantsPanel
        v-if="open && tab === 'acl'"
        ref="panel"
        resource="contest"
        :slug="contestId"
        :owner-id="ownerId"
        @updated="emit('updated')"
      /><ContestInvitations
        v-if="open && tab === 'invitations'"
        :contest-id="contestId"
      />
    </div>
  </dialog>
</template>
<style scoped>
.contest-access-dialog {
  width: min(1050px, calc(100vw - 32px));
  max-height: calc(100dvh - 48px);
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text);
  background: var(--surface);
  box-shadow: 0 24px 90px #0006;
}
.contest-access-dialog::backdrop {
  background: #0009;
  backdrop-filter: blur(3px);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
}
h2 {
  margin: 0;
  font-size: 18px;
}
nav {
  display: flex;
  padding: 0 20px;
  border-bottom: 1px solid var(--border);
}
nav button {
  background: transparent;
  color: var(--muted);
  padding: 10px 18px;
  border: 0;
  border-bottom: 2px solid transparent;
  border-radius: 0;
  cursor: pointer;
}
nav button.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
}
.access-body {
  padding: 18px 20px;
}
</style>
