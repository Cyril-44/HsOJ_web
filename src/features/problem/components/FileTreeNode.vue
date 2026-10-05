<script setup lang="ts">
import { ref, watch } from 'vue'
import type { TreeNode } from '../file-tree'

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
  'toggle-file': [id: string, checked: boolean]
  'toggle-dir-select': [node: TreeNode, checked: boolean]
  contextmenu: [event: MouseEvent, node: TreeNode]
}>()

function dirChecked(node: TreeNode): boolean | 'indeterminate' {
  const ids = filesUnder(node).map((f) => f.id)
  if (ids.length === 0) return false
  const count = ids.filter((id) => props.selected.has(id)).length
  if (count === 0) return false
  if (count === ids.length) return true
  return 'indeterminate'
}
function filesUnder(node: TreeNode): { id: string }[] {
  if (node.file) return [node.file]
  return [...node.children.values()].flatMap((child) => filesUnder(child))
}
const dirCheckbox = ref<HTMLInputElement | null>(null)
watch(
  () => [props.node, props.selected] as const,
  () => {
    if (dirCheckbox.value)
      dirCheckbox.value.indeterminate = dirChecked(props.node) === 'indeterminate'
  },
  { immediate: true, deep: true },
)
function formatSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} M`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} K`
  return `${bytes} B`
}
function onDirCheckbox(event: Event, node: TreeNode) {
  const checkbox = event.target as HTMLInputElement
  // indeterminate 态点击后 checked 不可靠：以「是否已全选」取反。
  const checked = dirChecked(node) === true ? false : checkbox.checked
  emit('toggle-dir-select', node, checked)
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
      :style="{ paddingLeft: `${depth * 14 + 4}px` }"
      @contextmenu.prevent.stop="$emit('contextmenu', $event, node)"
    >
      <button
        type="button"
        class="tree-toggle"
        :aria-expanded="expanded.has(node.path)"
        :aria-label="node.name"
        @click="$emit('toggle-dir', node.path)"
      >
        {{ expanded.has(node.path) ? '▾' : '▸' }}
      </button>
      <input
        ref="dirCheckbox"
        type="checkbox"
        :checked="dirChecked(node) === true"
        @change="onDirCheckbox($event, node)"
      >
      <button
        type="button"
        class="tree-name"
        :title="node.path"
        @click="$emit('toggle-dir', node.path)"
      >
        📁 {{ node.name }}
      </button>
    </div>
    <!-- 文件（.keep 占位不显示，但保留其支撑的目录） -->
    <div
      v-else-if="node.name !== '.keep'"
      class="tree-row"
      :style="{ paddingLeft: `${depth * 14 + 4}px` }"
      @contextmenu.prevent.stop="$emit('contextmenu', $event, node)"
    >
      <input
        type="checkbox"
        :checked="selected.has(node.file.id)"
        @change="$emit('toggle-file', node.file.id, ($event.target as HTMLInputElement).checked)"
      >
      <span
        class="tree-name tree-file-name"
        :title="node.file.path"
      >{{ node.name }}</span>
      <span
        v-if="referenceCounts?.[node.file.id]"
        class="tree-ref"
        :title="$t('problemFiles.referencedTitle')"
      >{{ $t('problemFiles.referenced', { count: referenceCounts[node.file.id] }) }}</span>
      <span class="muted tree-size">{{ formatSize(node.file.size) }}</span>
    </div>
    <ul
      v-if="!node.file && expanded.has(node.path)"
      class="tree-children"
    >
      <FileTreeNode
        v-for="child in [...node.children.values()].sort((a, b) => {
          const aDir = a.file ? 1 : 0
          const bDir = b.file ? 1 : 0
          if (aDir !== bDir) return aDir - bDir
          return a.name.localeCompare(b.name, undefined, { numeric: true })
        })"
        :key="child.path"
        :node="child"
        :depth="depth + 1"
        :selected="selected"
        :expanded="expanded"
        :reference-counts="referenceCounts"
        @toggle-dir="$emit('toggle-dir', $event)"
        @toggle-file="(id: string, checked: boolean) => $emit('toggle-file', id, checked)"
        @toggle-dir-select="(node: TreeNode, checked: boolean) => $emit('toggle-dir-select', node, checked)"
        @contextmenu="(event: MouseEvent, node: TreeNode) => $emit('contextmenu', event, node)"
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
