<script setup lang="ts">
import TerminalOutput from '../shared/components/TerminalOutput.vue'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import { useDomain } from '../shared/domain/useDomain'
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
const { domainPath } = useDomain()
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
  expected: StatementSample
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
    expected: { input: '', output: '' },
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
    expected,
    input: expected.input ?? '',
    removable: false,
  }))
  const customs = sampleTabs.value.filter((tab) => tab.removable)
  sampleTabs.value = [...builtin, ...customs]
  if (!sampleTabs.value.length)
    sampleTabs.value.push({
      label: t('ide.customTab', { n: 1 }),
      expected: { input: '', output: '' },
      input: '',
      removable: false,
    })
  activeTab.value = 0
}

function sectionTitle(index: number): string {
  return t('ide.sampleTab', { n: index + 1 })
}

const isRunning = ref(false)
const runResult = ref<IdeRunResult | null>(null)
let runSequence = 0

async function run() {
  if (isRunning.value || !editor.value?.canRun) return
  const input = sampleTabs.value[activeTab.value]?.input ?? ''
  const sequence = ++runSequence
  isRunning.value = true
  runResult.value = null
  errorMessage.value = ''
  try {
    const result = await problemApi.ideRun(slug.value, {
      ...editor.value.sampleSource,
      input,
    })
    if (runSequence === sequence) runResult.value = result
  } catch (error: unknown) {
    if (runSequence === sequence) errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (runSequence === sequence) isRunning.value = false
  }
}

const compileFailed = computed(
  () =>
    runResult.value !== null &&
    (runResult.value.verdict === 'compile_error' ||
      Boolean(runResult.value.compileError)),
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
    const detail = await problemApi.detail(slug.value)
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
const root = ref<HTMLElement | null>(null)
const fullscreen = ref(false)
const initialSplitRatio = window.innerWidth < 700 ? 0 : 0.42
let originalOverflow: string | undefined
let animation: Animation | undefined
async function toggleFullscreen() {
  if (!root.value) return
  animation?.cancel()
  const previous = root.value.getBoundingClientRect()
  fullscreen.value = !fullscreen.value
  if (fullscreen.value) {
    originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  } else {
    document.body.style.overflow = originalOverflow ?? ''
    originalOverflow = undefined
  }
  await nextTick()
  if (
    !root.value ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
    return
  const next = root.value.getBoundingClientRect()
  animation = root.value.animate(
    [
      {
        transform: `translate(${previous.left - next.left}px, ${previous.top - next.top}px) scale(${previous.width / next.width}, ${previous.height / next.height})`,
        opacity: 0.8,
      },
      { transform: 'none', opacity: 1 },
    ],
    { duration: 240, easing: 'cubic-bezier(.2,.7,.2,1)' },
  )
}
function escapeFullscreen(event: KeyboardEvent) {
  if (
    event.key === 'Escape' &&
    fullscreen.value &&
    !event.defaultPrevented &&
    !document.querySelector('dialog[open]')
  )
    void toggleFullscreen()
}
onMounted(() => {
  void load()
  document.addEventListener('keydown', escapeFullscreen)
})
onBeforeUnmount(() => {
  loadRequest++
  runSequence++
  animation?.cancel()
  if (originalOverflow !== undefined)
    document.body.style.overflow = originalOverflow
  document.removeEventListener('keydown', escapeFullscreen)
})
</script>

<template>
  <Teleport to="body" :disabled="!fullscreen">
    <section
      ref="root"
      class="page ide-page"
      :class="{ 'ide-page--fullscreen': fullscreen }"
    >
      <div class="ide-heading">
        <div class="ide-heading-title">
          <RouterLink class="back-link" :to="domainPath(`/problems/${slug}`)">
            ← {{ $t('problem.detail') }}
          </RouterLink>
          <h1>
            {{ $t('ide.title') }} <span>{{ problem?.slug }}</span>
          </h1>
        </div>
        <div class="ide-heading-actions">
          <button
            class="secondary ide-fullscreen"
            type="button"
            :disabled="isLoading"
            :aria-label="
              $t(fullscreen ? 'ide.exitFullscreen' : 'ide.fullscreen')
            "
            @click="toggleFullscreen"
          >
            <svg viewBox="0 0 20 20" aria-hidden="true">
              <path
                v-if="!fullscreen"
                d="M7 3H3v4m10-4h4v4M3 13v4h4m6 0h4v-4"
              />
              <path v-else d="M3 7h4V3m6 0v4h4M7 17v-4H3m14 0h-4v4" /></svg
            ><span>{{
              $t(fullscreen ? 'ide.exitFullscreen' : 'ide.fullscreen')
            }}</span></button
          ><button
            class="primary ide-submit"
            type="button"
            :disabled="!editor?.canSubmit"
            @click="editor?.submit()"
          >
            {{
              editor?.isSubmitting ? $t('common.loading') : $t('common.submit')
            }}
          </button>
        </div>
      </div>
      <div v-if="isLoading" class="card status-card">
        {{ $t('common.loading') }}
      </div>
      <div v-else-if="!problem" class="card status-card" role="alert">
        <button type="button" class="secondary" @click="load">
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
            <StatementRenderer v-if="content" :content="content" />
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
                      {{ tab.label }}</button
                    ><button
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
              <label v-if="sampleTabs[activeTab]" class="ide-input"
                >{{ $t('ide.input')
                }}<textarea
                  v-model="sampleTabs[activeTab].input"
                  rows="4"
                  class="mono"
                  spellcheck="false"
                />
              </label>
            </section>
            <section v-if="runResult" class="ide-result">
              <VerdictBadge
                :verdict-code="runResult.verdict"
                size="sm"
              /><template v-if="compileFailed">
                <h3>{{ $t('submission.compileOutput') }}</h3>
                <TerminalOutput
                  :text="runResult.compileError || runResult.stderr || ''"
                /> </template
              ><template v-else>
                <h3>{{ $t('ide.stdout') }}</h3>
                <pre class="mono ide-stdout">{{ runResult.stdout }}</pre>
                <template v-if="runResult.stderr">
                  <h3>{{ $t('ide.stderr') }}</h3>
                  <pre class="mono ide-stderr">{{ runResult.stderr }}</pre>
                </template>
              </template>
            </section>
          </section>
        </template>
      </SplitPane>
    </section>
  </Teleport>
</template>

<style scoped>
.ide-page {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  transform-origin: top left;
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
.ide-fullscreen {
  padding: 5px 8px;
  font-size: 12px;
}
.ide-fullscreen svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.5;
}
.ide-layout {
  height: max(560px, calc(100dvh - 210px));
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
.ide-page--fullscreen {
  position: fixed;
  inset: 0;
  z-index: 1000;
  height: 100dvh;
  padding: 10px;
  background: var(--bg);
  color: var(--text);
}
.ide-page--fullscreen .ide-layout {
  flex: 1;
  height: auto;
  min-height: 0;
}
@media (max-width: 600px) {
  .ide-fullscreen span {
    display: none;
  }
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
