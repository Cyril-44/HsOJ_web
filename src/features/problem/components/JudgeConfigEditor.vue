<script setup lang="ts">
import { computed } from 'vue'
import type { JudgeConfig } from '../judge-config'
import JudgeAssetField from './JudgeAssetField.vue'
const model = defineModel<JudgeConfig>({ required: true })
defineProps<{ type: string; slug?: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const checker = computed({
  get: () => model.value.checker?.kind ?? 'default',
  set: (kind: 'default' | 'token' | 'testlib') => {
    model.value.checker =
      kind === 'testlib' ? { kind, source: { text: '' } } : { kind }
  },
})
const mode = computed({
  get: () => model.value.communication?.mode ?? 'dual_source',
  set: (value: 'dual_source' | 'single_source') => {
    model.value.communication =
      value === 'dual_source'
        ? { mode: value }
        : { mode: value, harness: { text: '' } }
  },
})
function toggleWrap(field: 'prepend' | 'append', checked: boolean) {
  if (checked) (model.value.wrap ??= {})[field] = { text: '' }
  else {
    if (model.value.wrap) delete model.value.wrap[field]
    if (!model.value.wrap?.prepend && !model.value.wrap?.append)
      delete model.value.wrap
  }
}
</script>
<template>
  <section class="judge-config">
    <h2>{{ $t('judgeConfig.title') }}</h2>
    <p class="muted">
      {{ $t('judgeConfig.privateHint') }}
    </p>
    <template v-if="type === 'traditional' || type === 'output_only'">
      <label>{{ $t('judgeConfig.checker')
      }}<select v-model="checker">
        <option value="default">{{ $t('judgeConfig.default') }}</option>
        <option value="token">{{ $t('judgeConfig.token') }}</option>
        <option value="testlib">testlib</option>
      </select></label>
      <JudgeAssetField
        v-if="model.checker?.kind === 'testlib'"
        v-model="model.checker.source"
        label="checker.cpp"
        :slug="slug"
        @busy="emit('busy', $event)"
      />
    </template>
    <JudgeAssetField
      v-if="
        model.interactor && (type === 'interactive' || type === 'communication')
      "
      v-model="model.interactor"
      label="interactor.cpp"
      :slug="slug"
      @busy="emit('busy', $event)"
    />
    <template v-if="type === 'communication'">
      <label>{{ $t('judgeConfig.communication')
      }}<select v-model="mode">
        <option value="dual_source">{{ $t('judgeConfig.dual') }}</option>
        <option value="single_source">{{ $t('judgeConfig.single') }}</option>
      </select></label>
      <JudgeAssetField
        v-if="model.communication?.mode === 'single_source'"
        v-model="model.communication.harness"
        label="harness.cpp"
        :slug="slug"
        @busy="emit('busy', $event)"
      />
    </template>
    <h3>{{ $t('judgeConfig.headers') }}</h3>
    <div
      v-for="(header, index) in model.headers ?? []"
      :key="index"
      class="card header-field"
    >
      <label>{{ $t('judgeConfig.headerName')
      }}<input
        v-model="header.name"
        maxlength="128"
        placeholder="lib.h"
      ></label>
      <JudgeAssetField
        v-model="header.source"
        :label="header.name || 'header.h'"
        :slug="slug"
        @busy="emit('busy', $event)"
      />
      <button
        type="button"
        class="secondary"
        @click="model.headers!.splice(index, 1)"
      >
        {{ $t('statement.remove') }}
      </button>
    </div>
    <button
      type="button"
      class="secondary"
      @click="(model.headers ??= []).push({ name: '', source: { text: '' } })"
    >
      {{ $t('judgeConfig.addHeader') }}
    </button>
    <h3>{{ $t('judgeConfig.wrap') }}</h3>
    <template
      v-for="field in ['prepend', 'append'] as const"
      :key="field"
    >
      <label class="checkbox-label"><input
        type="checkbox"
        :checked="!!model.wrap?.[field]"
        @change="
          toggleWrap(field, ($event.target as HTMLInputElement).checked)
        "
      >{{ $t(`judgeConfig.${field}`) }}</label>
      <JudgeAssetField
        v-if="model.wrap?.[field]"
        v-model="model.wrap[field]!"
        :label="$t(`judgeConfig.${field}`)"
        :slug="slug"
        @busy="emit('busy', $event)"
      />
    </template>
  </section>
</template>
<style scoped>
.judge-config,
.header-field {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.header-field {
  padding: 16px;
}
</style>
