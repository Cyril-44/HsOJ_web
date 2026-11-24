<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ALLOWED_REACTION_EMOJIS } from './reactions'
import type { ReplyReactionSummary } from './types'

const props = withDefaults(
  defineProps<{
    reactions?: readonly ReplyReactionSummary[]
    disabled?: boolean
    busyEmoji?: string | null
  }>(),
  {
    reactions: () => [],
    disabled: false,
    busyEmoji: null,
  },
)

const emit = defineEmits<{
  toggle: [emoji: string, nextReacted: boolean]
}>()

const { t } = useI18n()
const pickerOpen = ref(false)
const rootRef = ref<HTMLElement | null>(null)

const reactedSet = computed(() => {
  const set = new Set<string>()
  for (const item of props.reactions ?? []) {
    if (item.reacted) set.add(item.emoji)
  }
  return set
})

const visibleReactions = computed(() =>
  (props.reactions ?? []).filter((item) => item.count > 0),
)

function pickEmoji(emoji: string) {
  if (props.disabled) return
  const next = !reactedSet.value.has(emoji)
  pickerOpen.value = false
  emit('toggle', emoji, next)
}

function onDocumentClick(event: MouseEvent) {
  if (!pickerOpen.value || !rootRef.value) return
  if (event.target instanceof Node && !rootRef.value.contains(event.target)) {
    pickerOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
})
</script>

<template>
  <div ref="rootRef" class="reply-reactions">
    <button
      v-for="item in visibleReactions"
      :key="item.emoji"
      type="button"
      class="reaction-pill"
      :class="{ reacted: item.reacted }"
      :disabled="disabled || busyEmoji === item.emoji"
      :aria-pressed="item.reacted"
      :aria-label="`${item.emoji} ${item.count}`"
      @click="emit('toggle', item.emoji, !item.reacted)"
    >
      <span class="reaction-emoji" aria-hidden="true">{{ item.emoji }}</span>
      <span class="reaction-count">{{ item.count }}</span>
    </button>

    <div v-if="!disabled" class="reaction-picker-wrap">
      <button
        type="button"
        class="reaction-add-btn"
        :aria-expanded="pickerOpen"
        :aria-label="t('reply.addReaction')"
        :title="t('reply.addReaction')"
        @click.stop="pickerOpen = !pickerOpen"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M8 14s1.5 2 4 2 4-2 4-2" />
          <line x1="9" y1="9" x2="9.01" y2="9" />
          <line x1="15" y1="9" x2="15.01" y2="9" />
        </svg>
        <span aria-hidden="true">+</span>
      </button>

      <div
        v-if="pickerOpen"
        class="reaction-picker-popover"
        role="dialog"
        :aria-label="t('reply.reactionPicker')"
      >
        <button
          v-for="emoji in ALLOWED_REACTION_EMOJIS"
          :key="emoji"
          type="button"
          class="reaction-picker-cell"
          :class="{ reacted: reactedSet.has(emoji) }"
          :aria-pressed="reactedSet.has(emoji)"
          :aria-label="emoji"
          @click.stop="pickEmoji(emoji)"
        >
          {{ emoji }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.reply-reactions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
}

.reaction-pill,
.reaction-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--border, #d1d5db);
  background: var(--surface, #ffffff);
  color: inherit;
  font-size: 12.5px;
  line-height: 1;
  cursor: pointer;
  transition:
    background-color 0.14s ease,
    border-color 0.14s ease,
    color 0.14s ease;
}

.reaction-pill:hover:not(:disabled),
.reaction-add-btn:hover:not(:disabled) {
  border-color: color-mix(in srgb, var(--primary, #2563eb) 45%, var(--border, #d1d5db));
  background: color-mix(in srgb, var(--primary, #2563eb) 8%, var(--surface, #ffffff));
}

.reaction-pill:disabled,
.reaction-add-btn:disabled {
  opacity: 0.65;
  cursor: default;
}

.reaction-pill.reacted {
  border-color: color-mix(in srgb, var(--primary, #2563eb) 55%, var(--border, #d1d5db));
  background: color-mix(in srgb, var(--primary, #2563eb) 14%, transparent);
  color: var(--primary, #1d4ed8);
  font-weight: 600;
}

.reaction-count {
  font-variant-numeric: tabular-nums;
}

.reaction-picker-wrap {
  position: relative;
  display: inline-flex;
}

.reaction-picker-popover {
  position: absolute;
  left: 0;
  bottom: calc(100% + 6px);
  z-index: 30;
  display: grid;
  grid-template-columns: repeat(6, 32px);
  gap: 4px;
  padding: 8px;
  border-radius: 10px;
  border: 1px solid var(--border, #d1d5db);
  background: var(--surface-raised, var(--surface, #ffffff));
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18);
}

.reaction-picker-cell {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 30px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  font-size: 16px;
  cursor: pointer;
}

.reaction-picker-cell:hover {
  background: color-mix(in srgb, currentColor 8%, transparent);
}

.reaction-picker-cell.reacted {
  border-color: color-mix(in srgb, var(--primary, #2563eb) 55%, transparent);
  background: color-mix(in srgb, var(--primary, #2563eb) 16%, transparent);
}

:root[data-theme='dark'] .reaction-pill.reacted {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.22);
  border-color: rgba(96, 165, 250, 0.55);
}

:root[data-theme='dark'] .reaction-picker-popover {
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .reaction-pill.reacted {
    color: #93c5fd;
    background: rgba(59, 130, 246, 0.22);
    border-color: rgba(96, 165, 250, 0.55);
  }

  :root:not([data-theme='light']) .reaction-picker-popover {
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
  }
}
</style>
