<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { filesUnder, sortedNodes, type TreeNode } from '../file-tree'

/**
 * 递归树节点行：目录（折叠/勾选级联）、文件（勾选 + 引用徽标）。
 * 操作统一走右键菜单（宿主持有 ContextMenu）；勾选状态与展开集合
 * 由父级持有（单向 props + 事件上抛）。
 */
const props = defineProps<{
  node: TreeNode
  depth: number
  selected: Set<string>
  expanded: Set<string>
  /** 文件 id → 测试点引用次数（徽标展示）。 */
  referenceCounts?: Record<string, number>
}>()
const emit = defineEmits<{
  'toggle-dir': [path: string]
  select: [node: TreeNode, event: MouseEvent | KeyboardEvent]
  contextmenu: [event: MouseEvent, node: TreeNode]
}>()

function dirChecked(node: TreeNode): boolean | 'indeterminate' {
  const ids = filesUnder(node)
    .filter((file) => file.path !== '.keep' && !file.path.endsWith('/.keep'))
    .map((f) => f.id)
  if (ids.length === 0) return false
  const count = ids.filter((id) => props.selected.has(id)).length
  if (count === 0) return false
  if (count === ids.length) return true
  return 'indeterminate'
}
const dirCheckbox = ref<HTMLInputElement | null>(null)
watch(
  () => [props.node, props.selected] as const,
  () => {
    if (dirCheckbox.value)
      dirCheckbox.value.indeterminate =
        dirChecked(props.node) === 'indeterminate'
  },
  { immediate: true, deep: true },
)
function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} M`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} K`
  return `${bytes} B`
}

function selectCheckbox(event: MouseEvent) {
  const input = event.target as HTMLInputElement
  emit('select', props.node, event)
  // 普通点击已选行时选择不变，但浏览器会切换 checkbox，需恢复受控状态。
  void nextTick(() => {
    const checked = props.node.file
      ? props.selected.has(props.node.file.id)
      : dirChecked(props.node)
    input.checked = checked === true
    input.indeterminate = checked === 'indeterminate'
  })
}
</script>

<script lang="ts">
export default { name: 'FileTreeNode' }
</script>

<template>
  <li>
    <!-- 目录 -->
    <div
      v-if="!node.file"
      class="tree-row tree-row--dir"
      :class="{ 'tree-row--selected': dirChecked(node) === true }"
      :data-file-path="node.path"
      data-file-kind="dir"
      role="button"
      tabindex="0"
      :aria-pressed="dirChecked(node) === true"
      :style="{ paddingLeft: `${depth * 14 + 4}px` }"
      @click="emit('select', node, $event)"
      @keydown.enter.self.prevent="emit('select', node, $event)"
      @keydown.space.self.prevent="emit('select', node, $event)"
      @dblclick.stop="$emit('toggle-dir', node.path)"
      @contextmenu.prevent.stop="$emit('contextmenu', $event, node)"
    >
      <button
        type="button"
        class="tree-toggle"
        :aria-expanded="expanded.has(node.path)"
        :aria-label="node.name"
        @click.stop="$emit('toggle-dir', node.path)"
        @dblclick.stop
      >
        {{ expanded.has(node.path) ? '▾' : '▸' }}
      </button>
      <input
        ref="dirCheckbox"
        type="checkbox"
        :checked="dirChecked(node) === true"
        :aria-label="node.name"
        tabindex="-1"
        @click.stop="selectCheckbox"
      >
      <span
        class="tree-name"
        :title="node.path"
      > 📁 {{ node.name }} </span>
    </div>
    <!-- 文件（.keep 占位不显示，但保留其支撑的目录） -->
    <div
      v-else-if="node.name !== '.keep'"
      class="tree-row"
      :class="{ 'tree-row--selected': selected.has(node.file.id) }"
      :data-file-path="node.path"
      data-file-kind="file"
      role="button"
      tabindex="0"
      :aria-pressed="selected.has(node.file.id)"
      :style="{ paddingLeft: `${depth * 14 + 4}px` }"
      @click="emit('select', node, $event)"
      @keydown.enter.self.prevent="emit('select', node, $event)"
      @keydown.space.self.prevent="emit('select', node, $event)"
      @contextmenu.prevent.stop="$emit('contextmenu', $event, node)"
    >
      <input
        type="checkbox"
        :checked="selected.has(node.file.id)"
        :aria-label="node.name"
        tabindex="-1"
        @click.stop="selectCheckbox"
      >
      <span
        class="tree-name tree-file-name"
        :title="node.file.path"
      >{{
        node.name
      }}</span>
      <span
        v-if="referenceCounts?.[node.file.id]"
        class="tree-ref"
        :title="$t('problemFiles.referencedTitle')"
      >{{
        $t('problemFiles.referenced', {
          count: referenceCounts[node.file.id],
        })
      }}</span>
      <span class="muted tree-size">{{ formatSize(node.file.size) }}</span>
    </div>
    <ul
      v-if="!node.file && expanded.has(node.path)"
      class="tree-children"
    >
      <FileTreeNode
        v-for="child in sortedNodes(node)"
        :key="child.path"
        :node="child"
        :depth="depth + 1"
        :selected="selected"
        :expanded="expanded"
        :reference-counts="referenceCounts"
        @toggle-dir="$emit('toggle-dir', $event)"
        @select="
          (node: TreeNode, event: MouseEvent | KeyboardEvent) =>
            emit('select', node, event)
        "
        @contextmenu="
          (event: MouseEvent, node: TreeNode) =>
            $emit('contextmenu', event, node)
        "
      />
    </ul>
  </li>
</template>

<style scoped>
.tree-row {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px 4px;
  border-radius: 6px;
  font-size: 12.5px;
}
.tree-row:hover {
  background: var(--surface-muted, #8881);
}
.tree-row--selected,
.tree-row--selected:hover {
  background: color-mix(in srgb, var(--primary) 22%, transparent);
  box-shadow: inset 3px 0 0 var(--primary);
}
.tree-row:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -2px;
}
.tree-toggle {
  border: none;
  background: none;
  cursor: pointer;
  width: 16px;
  padding: 0;
  color: inherit;
}
.tree-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.tree-row--dir .tree-name {
  background: none;
  border: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.tree-size {
  font-size: 10.5px;
  flex: none;
}
.tree-ref {
  flex: none;
  font-size: 10px;
  padding: 0 5px;
  border-radius: 999px;
  background: color-mix(in srgb, #4c6ef5 18%, transparent);
  color: var(--primary, #4c6ef5);
  font-weight: 600;
}
.tree-children {
  list-style: none;
  margin: 0;
  padding: 0;
}
</style>
