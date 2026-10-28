<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue'
import { NPopover } from 'naive-ui'
import { hasJudgeConfigNotice, type JudgeConfig } from '../judge-config'
import JudgeConfigNotice from './JudgeConfigNotice.vue'

const props = withDefaults(
  defineProps<{
    type: string
    config: JudgeConfig
    variant?: 'judge' | 'fileIO'
  }>(),
  { variant: 'judge' },
)
const fileIO = computed(() => props.variant === 'fileIO')
const isOpen = ref(false)
const descriptionId = useId()
watch(
  () => [props.type, props.config, props.variant],
  () => {
    isOpen.value = false
  },
)
</script>

<template>
  <NPopover
    v-if="fileIO ? Boolean(config.fileIO) : hasJudgeConfigNotice(type, config)"
    v-model:show="isOpen"
    trigger="hover"
    placement="bottom-start"
    :duration="150"
    @clickoutside="isOpen = false"
  >
    <template #trigger>
      <button
        class="judge-info-trigger"
        :class="{ 'fileio-info-trigger': fileIO }"
        type="button"
        :aria-label="
          $t(fileIO ? 'judgeConfig.fileIOInfoTitle' : 'judgeConfig.infoTitle')
        "
        :aria-describedby="isOpen ? descriptionId : undefined"
        :aria-expanded="isOpen"
        @focus="isOpen = true"
        @blur="isOpen = false"
        @click="isOpen = true"
        @keydown.esc.prevent.stop="isOpen = false"
      >
        <template v-if="fileIO">
          <svg
            viewBox="0 0 24 24"
            width="19"
            height="19"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"
            />
            <path d="M14 3v6h6M8 13h8m-3-3 3 3-3 3M16 18H8m3-3-3 3 3 3" />
          </svg>
          <span>IO</span>
        </template>
        <svg
          v-else
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v6" stroke-linecap="round" />
          <circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none" />
        </svg>
      </button>
    </template>
    <div
      :id="descriptionId"
      class="judge-info-content"
      :class="{ 'fileio-info-content': fileIO }"
      role="tooltip"
    >
      <template v-if="fileIO && config.fileIO">
        <strong>{{ $t('judgeConfig.fileIOInfoTitle') }}</strong>
        <p>{{ $t('judgeConfig.fileIOReadWriteHint') }}</p>
        <dl>
          <dt>{{ $t('judgeConfig.fileIOInput') }}</dt>
          <dd>
            <code>{{ config.fileIO.input }}</code>
          </dd>
          <dt>{{ $t('judgeConfig.fileIOOutput') }}</dt>
          <dd>
            <code>{{ config.fileIO.output }}</code>
          </dd>
        </dl>
      </template>
      <JudgeConfigNotice v-else :type="type" :config="config" />
    </div>
  </NPopover>
</template>

<style scoped>
.judge-info-trigger {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  padding: 0;
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  cursor: help;
}
.judge-info-trigger:hover,
.judge-info-trigger:focus-visible {
  color: var(--primary);
  background: var(--primary-soft);
}
.judge-info-trigger:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 3px;
}
.judge-info-content {
  width: min(360px, calc(100vw - 56px));
  font-size: 0.875rem;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.judge-info-content :deep(.judge-notice) {
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.judge-info-content :deep(p) {
  margin: 0;
}
.judge-info-content :deep(p + p) {
  margin-top: 8px;
}
.judge-info-content :deep(code) {
  display: inline-block;
  margin-inline-end: 6px;
}

.fileio-info-trigger {
  align-self: center;
  gap: 3px;
  width: auto;
  min-width: 48px;
  height: 28px;
  padding: 3px 7px;
  border: 1px solid color-mix(in srgb, currentColor 40%, transparent);
  border-radius: 5px;
  background: light-dark(#fff3d6, #3b2a09);
  color: light-dark(#854d0e, #facc68);
  font-size: 12px;
  font-weight: 750;
  line-height: 1;
}
.fileio-info-trigger:hover,
.fileio-info-trigger:focus-visible {
  color: light-dark(#713f12, #ffe39b);
  background: light-dark(#ffe8b3, #513a0c);
}
.fileio-info-content dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px 14px;
  margin: 10px 0 0;
}
.fileio-info-content dt {
  color: var(--muted);
}
.fileio-info-content dd {
  min-width: 0;
  margin: 0;
}
.fileio-info-content p {
  margin-top: 6px;
}
.fileio-info-content code {
  white-space: normal;
  overflow-wrap: anywhere;
}
</style>
