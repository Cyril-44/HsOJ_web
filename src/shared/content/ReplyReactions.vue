<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useI18n } from 'vue-i18n'
import zhEmojiDataUrl from 'emoji-picker-element-data/zh/cldr/data.json?url'
import enEmojiDataUrl from 'emoji-picker-element-data/en/emojibase/data.json?url'
import type Picker from 'emoji-picker-element/picker'
import type { I18n as EmojiPickerI18n } from 'emoji-picker-element/shared'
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

const { t, locale } = useI18n()
const pickerOpen = ref(false)
const pickerLoading = ref(false)
const pickerError = ref(false)
const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const popoverRef = ref<HTMLElement | null>(null)
const pickerMountRef = ref<HTMLElement | null>(null)
const popoverStyle = ref<Record<string, string>>({})

let pickerInstance: Picker | null = null
let themeObserver: MutationObserver | null = null
let colorSchemeQuery: MediaQueryList | null = null

const isChineseLocale = computed(() =>
  String(locale.value || '').toLowerCase().startsWith('zh'),
)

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
  if (props.disabled || !emoji) return
  const next = !reactedSet.value.has(emoji)
  pickerOpen.value = false
  emit('toggle', emoji, next)
}

function isDarkThemeActive(): boolean {
  if (typeof document === 'undefined') return false
  const explicit = document.documentElement.getAttribute('data-theme')
  if (explicit === 'dark') return true
  if (explicit === 'light') return false
  return Boolean(
    window.matchMedia?.('(prefers-color-scheme: dark)').matches,
  )
}

function syncPickerTheme() {
  if (!pickerInstance) return
  const dark = isDarkThemeActive()
  pickerInstance.classList.toggle('dark', dark)
  pickerInstance.classList.toggle('light', !dark)
}

async function resolvePickerConfig(): Promise<{
  dataSource: string
  locale: string
  i18n: EmojiPickerI18n
}> {
  if (isChineseLocale.value) {
    const mod = await import('emoji-picker-element/i18n/zh_CN')
    return {
      dataSource: zhEmojiDataUrl,
      locale: 'zh',
      i18n: mod.default,
    }
  }
  const mod = await import('emoji-picker-element/i18n/en')
  return {
    dataSource: enEmojiDataUrl,
    locale: 'en',
    i18n: mod.default,
  }
}

function updatePopoverPosition() {
  if (typeof window === 'undefined' || !triggerRef.value) return
  const rect = triggerRef.value.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const margin = 8
  const width = Math.min(352, Math.max(260, vw - margin * 2))
  const height = Math.min(390, Math.max(260, vh - margin * 2))

  let left = rect.left
  if (left + width > vw - margin) {
    left = vw - width - margin
  }
  if (left < margin) {
    left = margin
  }

  let top = rect.top - height - 6
  if (top < margin) {
    const belowTop = rect.bottom + 6
    top =
      belowTop + height <= vh - margin
        ? belowTop
        : Math.max(margin, vh - height - margin)
  }

  popoverStyle.value = {
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
    width: `${Math.round(width)}px`,
    height: `${Math.round(height)}px`,
  }
}

async function ensurePickerMounted() {
  if (!pickerMountRef.value) return
  if (pickerInstance) {
    syncPickerTheme()
    const cfg = await resolvePickerConfig()
    pickerInstance.dataSource = cfg.dataSource
    pickerInstance.locale = cfg.locale
    pickerInstance.i18n = cfg.i18n
    return
  }

  pickerLoading.value = true
  pickerError.value = false
  try {
    const [{ Picker: PickerCtor }, cfg] = await Promise.all([
      import('emoji-picker-element'),
      resolvePickerConfig(),
    ])
    if (!pickerOpen.value || !pickerMountRef.value) return
    const picker = new PickerCtor({
      dataSource: cfg.dataSource,
      locale: cfg.locale,
      i18n: cfg.i18n,
    })
    picker.classList.add('hsoj-emoji-picker')
    picker.addEventListener('emoji-click', (ev) => {
      const unicode = ev.detail?.unicode
      if (unicode) {
        pickEmoji(unicode)
      }
    })
    pickerMountRef.value.replaceChildren(picker)
    pickerInstance = picker
    syncPickerTheme()
  } catch {
    pickerError.value = true
  } finally {
    pickerLoading.value = false
  }
}

async function togglePicker() {
  if (props.disabled) return
  pickerOpen.value = !pickerOpen.value
  if (!pickerOpen.value) return
  await nextTick()
  updatePopoverPosition()
  await ensurePickerMounted()
}

function onDocumentClick(event: MouseEvent) {
  if (!pickerOpen.value) return
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  if (
    (rootRef.value && path.includes(rootRef.value)) ||
    (popoverRef.value && path.includes(popoverRef.value))
  ) {
    return
  }
  if (
    event.target instanceof Node &&
    (rootRef.value?.contains(event.target) || popoverRef.value?.contains(event.target))
  ) {
    return
  }
  pickerOpen.value = false
}

function onDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && pickerOpen.value) {
    pickerOpen.value = false
    triggerRef.value?.focus()
  }
}

function onViewportChange() {
  if (pickerOpen.value) {
    updatePopoverPosition()
  }
}

watch(pickerOpen, (open) => {
  if (!open) {
    pickerInstance = null
  }
})

watch(locale, () => {
  if (pickerOpen.value && pickerInstance) {
    void ensurePickerMounted()
  }
})

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
  window.addEventListener('resize', onViewportChange, { passive: true })
  window.addEventListener('scroll', onViewportChange, { passive: true, capture: true })

  if (typeof MutationObserver !== 'undefined') {
    themeObserver = new MutationObserver(() => syncPickerTheme())
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
  }
  if (typeof window.matchMedia === 'function') {
    colorSchemeQuery = window.matchMedia('(prefers-color-scheme: dark)')
    colorSchemeQuery.addEventListener?.('change', syncPickerTheme)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
  window.removeEventListener('resize', onViewportChange)
  window.removeEventListener('scroll', onViewportChange, true)
  themeObserver?.disconnect()
  colorSchemeQuery?.removeEventListener?.('change', syncPickerTheme)
  pickerInstance = null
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
        ref="triggerRef"
        type="button"
        class="reaction-add-btn"
        :aria-expanded="pickerOpen"
        :aria-label="t('reply.addReaction')"
        :title="t('reply.addReaction')"
        @click.stop="void togglePicker()"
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

      <Teleport to="body">
        <div
          v-if="pickerOpen"
          ref="popoverRef"
          class="reaction-picker-popover"
          :style="popoverStyle"
          role="dialog"
          :aria-label="t('reply.reactionPicker')"
          @click.stop
        >
          <div v-if="pickerLoading" class="reaction-picker-status">
            {{ t('common.loading') }}
          </div>
          <div v-else-if="pickerError" class="reaction-picker-status">
            {{ t('common.requestFailed') }}
          </div>
          <div ref="pickerMountRef" class="reaction-picker-mount" />
        </div>
      </Teleport>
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
  position: fixed;
  z-index: 2500;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid var(--border, #d1d5db);
  background: var(--surface-raised, var(--surface, #ffffff));
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.22);
}

.reaction-picker-mount {
  width: 100%;
  height: 100%;
}

.reaction-picker-mount :deep(emoji-picker) {
  width: 100%;
  height: 100%;
  --emoji-font-family: 'HsOJ Flags', 'Twemoji Mozilla', 'Apple Color Emoji',
    'Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji', 'EmojiOne Color',
    'Android Emoji', sans-serif;
  --border-radius: 0px;
  --border-size: 0px;
  --background: var(--surface-raised, var(--surface, #ffffff));
  --border-color: var(--border, #d1d5db);
  --input-border-color: var(--border, #d1d5db);
  --button-hover-background: rgba(148, 163, 184, 0.16);
  --button-active-background: rgba(37, 99, 235, 0.16);
  --indicator-color: var(--primary, #2563eb);
  --category-emoji-size: 1.15rem;
  --emoji-size: 1.35rem;
  --emoji-padding: 0.3rem;
}

.reaction-picker-status {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  padding: 16px;
  color: var(--ink-muted, #64748b);
  font-size: 13px;
}

:root[data-theme='dark'] .reaction-pill.reacted {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.22);
  border-color: rgba(96, 165, 250, 0.55);
}

:root[data-theme='dark'] .reaction-picker-popover {
  border-color: #2c3547;
  background: #171f2e;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
}

:root[data-theme='dark'] .reaction-picker-mount :deep(emoji-picker) {
  --background: #171f2e;
  --border-color: #2c3547;
  --input-border-color: #364154;
  --input-font-color: #e5e7eb;
  --category-font-color: #94a3b8;
  --indicator-color: #60a5fa;
  --button-hover-background: rgba(148, 163, 184, 0.18);
  --button-active-background: rgba(96, 165, 250, 0.24);
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .reaction-pill.reacted {
    color: #93c5fd;
    background: rgba(59, 130, 246, 0.22);
    border-color: rgba(96, 165, 250, 0.55);
  }

  :root:not([data-theme='light']) .reaction-picker-popover {
    border-color: #2c3547;
    background: #171f2e;
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
  }

  :root:not([data-theme='light']) .reaction-picker-mount :deep(emoji-picker) {
    --background: #171f2e;
    --border-color: #2c3547;
    --input-border-color: #364154;
    --input-font-color: #e5e7eb;
    --category-font-color: #94a3b8;
    --indicator-color: #60a5fa;
    --button-hover-background: rgba(148, 163, 184, 0.18);
    --button-active-background: rgba(96, 165, 250, 0.24);
  }
}
</style>
