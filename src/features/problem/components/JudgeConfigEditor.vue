<script setup lang="ts">
import { computed } from 'vue'
import type { JudgeConfig, JudgeWrap } from '../judge-config'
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
/** 双源通信题：每份代码独立的编译包装片段。 */
function toggleSourceWrap(role: 'main' | 'partner', field: 'prepend' | 'append', checked: boolean) {
  const communication = model.value.communication
  if (!communication || communication.mode !== 'dual_source') return
  const wrap: JudgeWrap = (communication[role] ??= {})
  if (checked) wrap[field] = { text: '' }
  else {
    delete wrap[field]
    if (!wrap.prepend && !wrap.append) delete communication[role]
  }
}
const judgeInInteractor = computed({
  get: () => Boolean(model.value.judgeInInteractor),
  set: (enabled: boolean) => {
    if (enabled) model.value.judgeInInteractor = true
    else {
      delete model.value.judgeInInteractor
      delete model.value.scoreMax
    }
  },
})
const scoreMaxDraft = computed({
  get: () => model.value.scoreMax ?? 1,
  set: (value: number) => {
    if (Number.isFinite(value) && value > 0 && value !== 1)
      model.value.scoreMax = value
    else delete model.value.scoreMax
  },
})
const fileIOEnabled = computed({
  get: () => Boolean(model.value.fileIO),
  set: (enabled: boolean) => {
    if (enabled) model.value.fileIO = { input: '', output: '' }
    else delete model.value.fileIO
  },
})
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
      <!-- 双源：每份代码各自的编译包装片段 -->
      <template v-if="model.communication?.mode === 'dual_source'">
        <div
          v-for="role in ['main', 'partner'] as const"
          :key="role"
          class="card source-wrap"
        >
          <h4>{{ role === 'main' ? $t('judgeConfig.mainProgram') : $t('judgeConfig.partnerProgram') }}</h4>
          <template
            v-for="field in ['prepend', 'append'] as const"
            :key="field"
          >
            <label class="checkbox-label"><input
              type="checkbox"
              :checked="!!model.communication[role]?.[field]"
              @change="
                toggleSourceWrap(role, field, ($event.target as HTMLInputElement).checked)
              "
            >{{ $t(`judgeConfig.${field}`) }}</label>
            <JudgeAssetField
              v-if="model.communication[role]?.[field]"
              v-model="model.communication[role]![field]!"
              :label="$t(`judgeConfig.${field}`)"
              :slug="slug"
              @busy="emit('busy', $event)"
            />
          </template>
        </div>
      </template>
    </template>
    <!-- 交互/通信：interactor 判题模式 -->
    <template v-if="type === 'interactive' || type === 'communication'">
      <label class="checkbox-label"><input
        v-model="judgeInInteractor"
        type="checkbox"
      >{{ $t('judgeConfig.judgeInInteractor') }}</label>
      <label v-if="model.judgeInInteractor">{{ $t('judgeConfig.scoreMax')
      }}<input
        v-model.number="scoreMaxDraft"
        type="number"
        min="0"
        step="any"
        placeholder="1"
      ></label>
      <p
        v-if="model.judgeInInteractor"
        class="muted"
      >
        {{ $t('judgeConfig.judgeInInteractorHint') }}
      </p>
    </template>
    <!-- 传统题：文件 IO 重定向 -->
    <template v-if="type === 'traditional'">
      <label class="checkbox-label"><input
        v-model="fileIOEnabled"
        type="checkbox"
      >{{ $t('judgeConfig.fileIO') }}</label>
      <div
        v-if="model.fileIO"
        class="card fileio-fields"
      >
        <label>{{ $t('judgeConfig.fileIOInput')
        }}<input
          v-model="model.fileIO.input"
          placeholder="xxx.in"
          maxlength="128"
        ></label>
        <label>{{ $t('judgeConfig.fileIOOutput')
        }}<input
          v-model="model.fileIO.output"
          placeholder="xxx.out"
          maxlength="128"
        ></label>
        <p class="muted">
          {{ $t('judgeConfig.fileIOHint') }}
        </p>
      </div>
    </template>
    <!-- Output Only 不编译：不提供头文件与编译包装片段。 -->
    <template v-if="type !== 'output_only'">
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
    </template>
    <h3 v-if="type !== 'output_only'">{{ $t('judgeConfig.wrap') }}</h3>
    <template v-if="type !== 'output_only'">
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
.source-wrap h4 { margin: 0 0 8px; }
.fileio-fields { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.fileio-fields label { flex: 1 1 180px; display: flex; flex-direction: column; gap: 4px; }
.fileio-fields .muted { flex-basis: 100%; margin: 0; }
</style>
