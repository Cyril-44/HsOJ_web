<script setup lang="ts">
import { computed } from 'vue'
import type { LanguageCatalogEntry, ProblemLanguage } from '../types'
import { languageRefOf } from '../problem-languages'

/**
 * 可用语言管理器（题目编辑页）：按语言分组的版本勾选 chips，
 * 勾选的条目可就地编辑编译选项（options）与模板（template）。
 * v-model 为全量钉死列表；空数组 = 清除钉死、回退旧语义语言集。
 */
const props = defineProps<{ catalog: LanguageCatalogEntry[] }>()
const modelValue = defineModel<ProblemLanguage[]>({ required: true })

const groups = computed(() => {
  const map = new Map<string, LanguageCatalogEntry[]>()
  for (const entry of props.catalog) {
    const list = map.get(entry.language) ?? []
    list.push(entry)
    map.set(entry.language, list)
  }
  return [...map.entries()].map(([language, versions]) => ({
    language,
    versions,
  }))
})

function displayName(entry: LanguageCatalogEntry): string {
  return entry.displayName || `${entry.language} ${entry.version}`.trim()
}

function refOf(entry: LanguageCatalogEntry): string {
  return entry.version ? `${entry.language}/${entry.version}` : entry.language
}

function isChecked(entry: LanguageCatalogEntry): boolean {
  return modelValue.value.some(
    (item) => languageRefOf(item) === refOf(entry),
  )
}

function entryOf(entry: LanguageCatalogEntry): ProblemLanguage | undefined {
  return modelValue.value.find(
    (item) => languageRefOf(item) === refOf(entry),
  )
}

/** 按 catalog 顺序重排，保证全量替换时顺序稳定。 */
function sorted(items: ProblemLanguage[]): ProblemLanguage[] {
  const order = new Map(props.catalog.map((entry, index) => [refOf(entry), index]))
  return [...items].sort(
    (a, b) =>
      (order.get(`${a.language}/${a.version}`) ?? 999) -
      (order.get(`${b.language}/${b.version}`) ?? 999),
  )
}

function toggle(entry: LanguageCatalogEntry, checked: boolean) {
  const rest = modelValue.value.filter(
    (item) => languageRefOf(item) !== refOf(entry),
  )
  modelValue.value = checked
    ? sorted([...rest, { language: entry.language, version: entry.version }])
    : rest
}

function patch(
  entry: LanguageCatalogEntry,
  patchFields: Partial<ProblemLanguage>,
) {
  modelValue.value = modelValue.value.map((item) =>
    languageRefOf(item) === refOf(entry)
      ? { ...item, ...patchFields }
      : item,
  )
}
</script>

<template>
  <div class="language-manager">
    <div
      v-for="group in groups"
      :key="group.language"
      class="lang-group"
    >
      <span class="lang-name">{{ group.language }}</span>
      <div class="lang-versions">
        <label
          v-for="entry in group.versions"
          :key="refOf(entry)"
          class="lang-chip"
          :class="{ active: isChecked(entry) }"
        >
          <input
            type="checkbox"
            :checked="isChecked(entry)"
            @change="toggle(entry, ($event.target as HTMLInputElement).checked)"
          >
          {{ displayName(entry) }}
        </label>
      </div>
    </div>
    <template
      v-for="entry in catalog"
      :key="`cfg-${refOf(entry)}`"
    >
      <div
        v-if="entryOf(entry)"
        class="lang-config"
      >
        <span class="mono lang-config-ref">{{ refOf(entry) }}</span>
        <label class="lang-options">
          {{ $t('problemEditor.languageOptions') }}
          <input
            :value="entryOf(entry)?.options ?? ''"
            type="text"
            class="mono"
            maxlength="256"
            :placeholder="'-O2'"
            @input="
              patch(entry, {
                options: ($event.target as HTMLInputElement).value || undefined,
              })
            "
          >
        </label>
        <details class="lang-template">
          <summary>{{ $t('problemEditor.languageTemplate') }}</summary>
          <textarea
            :value="entryOf(entry)?.template ?? ''"
            rows="5"
            class="mono"
            spellcheck="false"
            :placeholder="$t('problemEditor.languageTemplateHint')"
            @input="
              patch(entry, {
                template: ($event.target as HTMLTextAreaElement).value || undefined,
              })
            "
          />
        </details>
      </div>
    </template>
    <p
      v-if="modelValue.length === 0"
      class="muted lang-empty"
    >
      {{ $t('problemEditor.languagesEmpty') }}
    </p>
  </div>
</template>

<style scoped>
.language-manager {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
}
.lang-group {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.lang-name {
  min-width: 64px;
  font-family: monospace;
  font-weight: 700;
  font-size: 0.86rem;
  color: var(--muted);
}
.lang-versions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.lang-chip {
  display: inline-flex !important;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: inherit;
  font: inherit;
  font-size: 0.82rem;
  cursor: pointer;
  user-select: none;
}
.lang-chip:hover {
  border-color: var(--primary);
  color: var(--primary);
}
.lang-chip.active {
  border-color: var(--primary);
  background: var(--primary-soft);
  color: var(--primary);
  font-weight: 650;
}
.lang-chip input {
  margin: 0;
  accent-color: var(--primary);
}
.lang-config {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border-left: 3px solid var(--primary-soft);
  background: color-mix(in srgb, var(--primary-soft) 30%, transparent);
  border-radius: 0 8px 8px 0;
}
.lang-config-ref {
  font-size: 0.8rem;
  color: var(--primary);
  font-weight: 700;
}
.lang-options {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.82rem;
  color: var(--muted);
}
.lang-options input {
  flex: 1;
  max-width: 320px;
  padding: 5px 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: inherit;
  font-size: 0.82rem;
}
.lang-template summary {
  cursor: pointer;
  font-size: 0.82rem;
  color: var(--muted);
}
.lang-template textarea {
  width: 100%;
  box-sizing: border-box;
  margin-top: 6px;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: inherit;
  font-size: 0.82rem;
  resize: vertical;
}
.lang-empty {
  margin: 0;
  font-size: 0.82rem;
}
</style>
