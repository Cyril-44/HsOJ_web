<script setup lang="ts">
import TerminalOutput from '../shared/components/TerminalOutput.vue'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type { IdeRunResult, ProblemDetail } from '../features/problem/types'
import { selectContent } from '../features/problem/statement'
import type { StatementSample } from '../features/problem/types'
import StatementRenderer from '../features/problem/components/StatementRenderer.vue'
import JudgeConfigInfo from '../features/problem/components/JudgeConfigInfo.vue'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { useWorkspace } from '../shared/domain/useWorkspace'
import SplitPane from '../shared/components/SplitPane.vue'
import ProblemSubmissionEditor from '../features/submission/components/ProblemSubmissionEditor.vue'

/**
 * 在线 IDE：左侧题面（复用题面渲染），右侧语言选择 + 代码编辑器 +
 * 样例标签页（输入可编辑）+ 同步运行（POST /problems/{slug}/ide/run，
 * 等待评测结果，不设固定超时）。verdict/stdout/stderr/编译错误分面板展示。
 */
const route = useRoute()
const { t } = useI18n()
const { locale } = useLocale()
const { workspacePath } = useWorkspace()
const slug = computed(() => String(route.params.slug ?? ''))
const problem = ref<ProblemDetail | null>(null)
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

const editor = ref<InstanceType<typeof ProblemSubmissionEditor> | null>(null)
const content = computed(() =>
  selectContent(problem.value?.currentRevision.branches ?? [], locale.value),
)

/** 样例标签页：custom 模式取 type=="sample" 板块，标准模板取 samples 数组。 */
type SampleTab = {
  label: string
  expectedOutput: string | null
  initialInput: string
  input: string
  removable: boolean
}
const sampleTabs = ref<SampleTab[]>([])
const activeTab = ref(0)
let customSampleSeq = 0

function addSample() {
  customSampleSeq += 1
  sampleTabs.value.push({
    label: t('ide.customTab', { n: customSampleSeq }),
    expectedOutput: null,
    initialInput: '',
    input: '',
    removable: true,
  })
  activeTab.value = sampleTabs.value.length - 1
}

function removeSample(index: number) {
  if (!sampleTabs.value[index]?.removable) return
  sampleTabs.value.splice(index, 1)
  if (activeTab.value >= sampleTabs.value.length)
    activeTab.value = Math.max(0, sampleTabs.value.length - 1)
}

function rebuildSampleTabs() {
  const item = content.value
  const samples: StatementSample[] = []
  if (item?.statementMode === 'custom') {
    for (const section of item.sections ?? []) {
      if (section.type === 'sample') samples.push(section.sample)
    }
  } else if (item?.samples?.length) {
    samples.push(...item.samples)
  }
  const builtin = samples.map((expected, index) => ({
    label: sectionTitle(index),
    expectedOutput: typeof expected.output === 'string' ? expected.output : null,
    initialInput: expected.input ?? '',
    input: expected.input ?? '',
    removable: false,
  }))
  const customs = sampleTabs.value.filter((tab) => tab.removable)
  sampleTabs.value = [...builtin, ...customs]
  if (!sampleTabs.value.length)
    sampleTabs.value.push({
      label: t('ide.customTab', { n: 1 }),
      expectedOutput: null,
      initialInput: '',
      input: '',
      removable: false,
    })
  activeTab.value = 0
}

function sectionTitle(index: number): string {
  return t('ide.sampleTab', { n: index + 1 })
}

const isRunning = ref(false)
const runResult = ref<{ result: IdeRunResult; runOnly: boolean } | null>(null)
let runSequence = 0

async function run() {
  if (isRunning.value || !editor.value?.canRun) return
  const tab = sampleTabs.value[activeTab.value]
  const input = tab?.input ?? ''
  const traditional = problem.value?.currentRevision.typeCode === 'traditional'
  const expectedOutput = tab && tab.expectedOutput !== null && tab.input === tab.initialInput
    ? tab.expectedOutput
    : null
  const compared = traditional && expectedOutput !== null
  const runOnly = traditional && !compared
  const sequence = ++runSequence
  isRunning.value = true
  runResult.value = null
  errorMessage.value = ''
  try {
    const result = await problemApi.ideRun(slug.value, {
      ...editor.value.sampleSource,
      input,
      ...(traditional && expectedOutput !== null ? { expectedOutput } : {}),
    })
    if (runSequence === sequence) runResult.value = { result, runOnly }
  } catch (error: unknown) {
    if (runSequence === sequence) errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (runSequence === sequence) isRunning.value = false
  }
}

const compileFailed = computed(
  () =>
    runResult.value !== null &&
    (runResult.value.result.verdict === 'compile_error' ||
      Boolean(runResult.value.result.compileError)),
)
const runVerdict = computed(() => runResult.value?.result.verdict)
const showRunCompleted = computed(
  () => runVerdict.value === 'accepted' && runResult.value?.runOnly === true,
)

let loadRequest = 0
async function load() {
  const request = ++loadRequest
  isLoading.value = true
  problem.value = null
  runSequence++
  isRunning.value = false
  runResult.value = null
  sampleTabs.value = []
  customSampleSeq = 0
  errorMessage.value = ''
  try {
    const detail = await problemApi.detail(slug.value, { published: true })
    if (request !== loadRequest) return
    problem.value = detail
    rebuildSampleTabs()
  } catch (error: unknown) {
    if (request === loadRequest) errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (request === loadRequest) isLoading.value = false
  }
}

watch(slug, load)
watch(content, rebuildSampleTabs)
const initialSplitRatio = window.innerWidth < 700 ? 0 : 0.42
let originalOverflow = ''
onMounted(() => {
  originalOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  void load()
})
onBeforeUnmount(() => {
  loadRequest++
  runSequence++
  document.body.style.overflow = originalOverflow
})
</script>

<template>
  <section class="page ide-page">
    <div class="ide-heading">
      <div class="ide-heading-title">
        <RouterLink
          class="back-link"
          :to="workspacePath(`/problems/${slug}`)"
        >
          ← {{ $t('problem.detail') }}
        </RouterLink>
        <h1>
          {{ $t('ide.title') }} <span>{{ problem?.slug }}</span>
        </h1>
      </div>
      <div class="ide-heading-actions">
        <button
          class="primary ide-submit"
          type="button"
          :disabled="!editor?.canSubmit"
          :aria-busy="editor?.isSubmitting || undefined"
          @click="editor?.submit()"
        >
          {{ $t('common.submit') }}
        </button>
      </div>
    </div>
    <template v-if="isLoading" />
    <div
      v-else-if="!problem"
      class="card status-card"
      role="alert"
    >
      <button
        type="button"
        class="secondary"
        @click="load"
      >
        {{ $t('common.retry') }}
      </button>
    </div>
    <SplitPane
      v-else
      class="ide-layout"
      storage-key="oj.ide.split"
      :min-left="160"
      :min-right="180"
      :min-viewport-width="0"
      :default-ratio="initialSplitRatio"
      collapsible
    >
      <template #left>
        <section class="ide-statement">
          <h2>
            <JudgeConfigInfo
              variant="fileIO"
              :type="problem.currentRevision.typeCode"
              :config="problem.currentRevision.typeConfig ?? {}"
            />
            <span>{{ content?.title ?? problem.slug }}</span>
          </h2>
          <StatementRenderer
            v-if="content"
            :content="content"
            :attachment-scope="{ slug: problem.slug }"
          />
        </section>
      </template>
      <template #right>
        <section class="ide-panel">
          <ProblemSubmissionEditor
            :key="slug"
            ref="editor"
            :problem="problem"
            compact
          />
          <section class="ide-io">
            <div class="ide-tabs-row">
              <div
                class="tabs ide-tabs"
                role="tablist"
                :aria-label="$t('ide.samples')"
              >
                <div
                  v-for="(tab, index) in sampleTabs"
                  :key="index"
                  class="ide-tab-wrap"
                >
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="activeTab === index"
                    :class="{ active: activeTab === index }"
                    @click="activeTab = index"
                  >
                    {{ tab.label }}
                  </button><button
                    v-if="tab.removable"
                    type="button"
                    class="ide-tab-remove"
                    :aria-label="$t('ide.removeSample', { label: tab.label })"
                    @click.stop="removeSample(index)"
                  >
                    ×
                  </button>
                </div>
              </div>
              <button
                class="secondary small-button ide-add-sample"
                type="button"
                :title="$t('ide.addSample')"
                :aria-label="$t('ide.addSample')"
                @click="addSample"
              >
                ＋
              </button>
              <button
                class="primary ide-run"
                type="button"
                :disabled="isRunning || !editor?.canRun"
                :title="
                  editor?.canRun ? $t('ide.run') : $t('ide.sampleRunHint')
                "
                @click="run"
              >
                {{ isRunning ? $t('ide.running') : $t('ide.run') }}
              </button>
            </div>
            <label
              v-if="sampleTabs[activeTab]"
              class="ide-input"
            >{{ $t('ide.input')
            }}<textarea
              v-model="sampleTabs[activeTab].input"
              rows="4"
              class="mono"
              spellcheck="false"
            />
            </label>
            <div
              v-if="sampleTabs[activeTab] && sampleTabs[activeTab].expectedOutput !== null"
              class="ide-expected"
            ><span>{{ $t('ide.expectedOutput') }}</span><pre class="mono ide-expected-output">{{ sampleTabs[activeTab].expectedOutput }}</pre>
            </div>
          </section>
          <section
            v-if="runResult"
            class="ide-result"
          >
            <VerdictBadge
              v-if="!showRunCompleted"
              :verdict-code="runResult.result.verdict"
              size="sm"
            /><span v-else class="ide-run-completed">{{ $t('ide.runCompleted') }}</span><template v-if="compileFailed">
              <h3>{{ $t('submission.compileOutput') }}</h3>
              <TerminalOutput
                :text="runResult.result.compileError || runResult.result.stderr || ''"
              />
            </template><template v-else>
              <h3>{{ $t('ide.stdout') }}</h3>
              <pre class="mono ide-stdout">{{ runResult.result.stdout }}</pre>
              <template v-if="runResult.result.stderr">
                <h3>{{ $t('ide.stderr') }}</h3>
                <pre class="mono ide-stderr">{{ runResult.result.stderr }}</pre>
              </template>
            </template>
          </section>
        </section>
      </template>
    </SplitPane>
  </section>
</template>

<style scoped>
.ide-page {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  position: fixed;
  inset: 0;
  z-index: 1000;
  height: 100dvh;
  padding: 10px;
  overflow: hidden;
  background: var(--bg);
  color: var(--text);
  transform-origin: center;
}
.ide-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ide-heading-title {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
}
.ide-heading h1 {
  margin: 0;
  font-size: 1.25rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ide-heading h1 span {
  margin-left: 6px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 400;
}
.ide-heading .back-link {
  font-size: 12px;
  flex: none;
  margin: 0;
}
.ide-heading-actions {
  display: flex;
  align-items: center;
  flex: none;
  gap: 8px;
}
.ide-layout {
  flex: 1;
  height: auto;
  min-height: 0;
}
.ide-statement {
  min-width: 0;
  min-height: 100%;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--surface);
}
.ide-statement h2 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin: 0 0 14px;
  font-size: 1.25rem;
}
.ide-statement h2 span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.ide-panel {
  display: grid;
  align-content: start;
  gap: 10px;
  min-width: 0;
}
.ide-io,
.ide-result {
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--surface);
}
.ide-tabs-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}
.ide-tabs {
  display: flex;
  flex: 1;
  flex-wrap: nowrap;
  overflow-x: auto;
  min-width: 0;
  margin: 0;
  padding: 0;
  gap: 4px;
}
.ide-tab-wrap {
  display: inline-flex;
  flex: none;
  align-items: center;
}
.ide-tabs [role='tab'] {
  padding: 5px 8px;
  border-radius: 3px;
  font-size: 12px;
  white-space: nowrap;
}
.ide-tab-remove {
  margin-left: 2px;
  padding: 2px 4px;
  border: 0;
  color: var(--muted);
  background: transparent;
  cursor: pointer;
}
.ide-add-sample {
  flex: none;
  width: 28px;
  padding: 4px;
}
.ide-run {
  flex: none;
  min-width: 64px;
  padding: 5px 10px;
  font-size: 12px;
}
.ide-input {
  display: grid;
  gap: 5px;
  padding-top: 8px;
  font-size: 12px;
  color: var(--muted);
}
.ide-input textarea {
  width: 100%;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  resize: vertical;
  color: var(--text);
  background: var(--surface-raised);
}
.ide-expected {
  display: grid;
  gap: 5px;
  padding-top: 8px;
  font-size: 12px;
  color: var(--muted);
}
.ide-expected-output {
  min-height: 2.5em;
  max-height: 180px;
  overflow: auto;
  margin: 0;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface-muted);
  color: var(--text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.ide-run-completed {
  color: var(--muted);
  font-size: 12px;
}
.ide-result h3 {
  margin: 10px 0 5px;
  font-size: 13px;
}
.ide-stdout,
.ide-stderr {
  margin: 0;
  padding: 8px;
  border-radius: 4px;
  background: var(--surface-muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 12px;
}
.ide-stderr {
  color: light-dark(#be123c, #fda4af);
}
.ide-workspace-enter-active {
  transition:
    opacity 220ms ease,
    transform 220ms cubic-bezier(0.2, 0.7, 0.2, 1);
}
.ide-workspace-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
  pointer-events: none;
}
.ide-workspace-enter-from,
.ide-workspace-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.985);
}
@media (prefers-reduced-motion: reduce) {
  .ide-workspace-enter-active,
  .ide-workspace-leave-active {
    transition: none;
  }
}
@media (max-width: 600px) {
  .ide-statement {
    padding: 8px;
    font-size: 12px;
  }
  .ide-statement h2 {
    font-size: 15px;
  }
  .ide-heading h1 span {
    display: none;
  }
}
</style>
