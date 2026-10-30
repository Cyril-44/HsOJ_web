<script setup lang="ts">
import { computed } from 'vue'
import { pageWindow } from '../pagination'
import IconButton from './IconButton.vue'

/**
 * 通用分页条：首页/上一页/页码窗口/下一页/末页 + 汇总信息。
 * 单页时整个组件不渲染；页码由父组件持有（v-model:page）。
 */
const props = defineProps<{
  page: number
  pages: number
  total?: number
}>()
const emit = defineEmits<{ 'update:page': [value: number] }>()

const tokens = computed(() => pageWindow(props.page, props.pages))

function go(value: number) {
  const target = Math.min(props.pages, Math.max(1, value))
  if (target !== props.page) emit('update:page', target)
}
</script>

<template>
  <nav
    v-if="pages > 1"
    class="pagination-bar"
    :aria-label="$t('pagination.label')"
  >
    <IconButton
      icon="first"
      :disabled="page <= 1"
      @click="go(1)"
    />
    <IconButton
      icon="previous"
      :disabled="page <= 1"
      @click="go(page - 1)"
    />
    <template
      v-for="(token, index) in tokens"
      :key="`${index}-${token}`"
    >
      <span
        v-if="token === 'ellipsis'"
        class="page-ellipsis"
        aria-hidden="true"
      >…</span>
      <button
        v-else
        type="button"
        class="page-btn"
        :class="{ active: token === page }"
        :aria-current="token === page ? 'page' : undefined"
        :aria-label="$t('pagination.gotoPage', { page: token })"
        @click="go(token)"
      >
        {{ token }}
      </button>
    </template>
    <IconButton
      icon="next"
      :disabled="page >= pages"
      @click="go(page + 1)"
    />
    <IconButton
      icon="last"
      :disabled="page >= pages"
      @click="go(pages)"
    />
    <span class="page-summary">
      {{
        total === undefined
          ? $t('pagination.summaryNoTotal', { page, pages })
          : $t('pagination.summary', { total, page, pages })
      }}
    </span>
  </nav>
</template>

<style scoped>
.pagination-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin-top: 14px;
}
.page-btn {
  min-width: 34px;
  padding: 5px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: inherit;
  font: inherit;
  font-size: 0.86rem;
  line-height: 1.4;
  cursor: pointer;
}
.page-btn:hover:not(:disabled) {
  border-color: var(--primary);
  color: var(--primary);
}
.page-btn.active {
  background: var(--primary);
  border-color: var(--primary);
  color: white;
  font-weight: 700;
}
.page-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.page-ellipsis {
  padding: 0 2px;
  color: var(--muted);
}
.page-summary {
  margin-left: 10px;
  color: var(--muted);
  font-size: 0.8rem;
  white-space: nowrap;
}
</style>
