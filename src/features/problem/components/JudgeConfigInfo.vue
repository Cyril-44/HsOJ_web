<script setup lang="ts">
import { ref, useId, watch } from 'vue'
import { NPopover } from 'naive-ui'
import { hasJudgeConfigNotice, type JudgeConfig } from '../judge-config'
import JudgeConfigNotice from './JudgeConfigNotice.vue'

const props = defineProps<{ type: string; config: JudgeConfig }>()
const isOpen = ref(false)
const descriptionId = useId()
watch(
  () => [props.type, props.config],
  () => {
    isOpen.value = false
  },
)
</script>

<template>
  <NPopover
    v-if="hasJudgeConfigNotice(type, config)"
    v-model:show="isOpen"
    trigger="hover"
    placement="bottom-start"
    :duration="150"
    @clickoutside="isOpen = false"
  >
    <template #trigger>
      <button
        class="judge-info-trigger"
        type="button"
        :aria-label="$t('judgeConfig.infoTitle')"
        :aria-describedby="isOpen ? descriptionId : undefined"
        :aria-expanded="isOpen"
        @focus="isOpen = true"
        @blur="isOpen = false"
        @click="isOpen = true"
        @keydown.esc.prevent.stop="isOpen = false"
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          aria-hidden="true"
        >
          <circle
            cx="12"
            cy="12"
            r="9"
          />
          <path
            d="M12 11v6"
            stroke-linecap="round"
          />
          <circle
            cx="12"
            cy="7.5"
            r="1"
            fill="currentColor"
            stroke="none"
          />
        </svg>
      </button>
    </template>
    <div
      :id="descriptionId"
      class="judge-info-content"
      role="tooltip"
    >
      <JudgeConfigNotice
        :type="type"
        :config="config"
      />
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
</style>
