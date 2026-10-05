<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type { IdeRunResult, ProblemDetail } from '../features/problem/types'
import { selectContent } from '../features/problem/statement'
import type { StatementSample } from '../features/problem/types'
import StatementRenderer from '../features/problem/components/StatementRenderer.vue'
import LanguagePicker from '../features/problem/components/LanguagePicker.vue'
import VerdictBadge from '../shared/components/VerdictBadge.vue'
import CodeEditor from '../shared/components/CodeEditor.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import { useLanguageTemplate } from '../features/problem/use-language-template'
import { firstLanguageRef, templateFor } from '../features/problem/problem-languages'
import { getApiErrorMessage } from '../shared/api/http'
import { useLocale } from '../shared/i18n/useLocale'
import { useDomain } from '../shared/domain/useDomain'

/**
 * 在线 IDE：左侧题面（复用题面渲染），右侧语言选择 + 代码编辑器 +
 * 样例标签页（输入可编辑）+ 同步运行（POST /problems/{slug}/ide/run，
 * 后端最长 60s）。verdict/stdout/stderr/编译错误分面板展示。
 */
const route = useRoute()
const { t } = useI18n()
const { locale } = useLocale()
const { domainPath } = useDomain()
const slug = computed(() => String(route.params.slug ?? ''))
const problem = ref<ProblemDetail | null>(null)
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')

const languageRef = ref('')
const source = ref('')
const { confirmVisible, lastTemplate, switchTo, confirm, cancel } =
  useLanguageTemplate(() => problem.value, source, languageRef)

const pickerRef = ref<InstanceType<typeof LanguagePicker> | null>(null)
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
watch(confirmVisible, (visible) => {
  if (visible) confirmDialog.value?.show()
})
function onLanguageRefChange(next: string) {
  switchTo(next)
}
function onSwitchCancel() {
  cancel()
  pickerRef.value?.reset()
}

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
    label: sectionTitle(item, index),
    expected,
    input: expected.input ?? '',
    removable: false,
  }))
  const customs = sampleTabs.value.filter((tab) => tab.removable)
  sampleTabs.value = [...builtin, ...customs]
  activeTab.value = 0
}

function sectionTitle(
  item: ReturnType<typeof selectContent>,
  index: number,
): string {
  return t('ide.sampleTab', { n: index + 1 })
}

const isRunning = ref(false)
const timedOut = ref(false)
const runResult = ref<IdeRunResult | null>(null)
let runSequence = 0
const IDE_TIMEOUT_MS = 60_000

async function run() {
  if (isRunning.value || !problem.value) return
  const input = sampleTabs.value[activeTab.value]?.input ?? ''
  const sequence = ++runSequence
  isRunning.value = true
  timedOut.value = false
  runResult.value = null
  errorMessage.value = ''
  const timeout = setTimeout(() => {
    // 后端 60s 后自己会 503；到点前端先解除占用并允许重试，迟到响应丢弃。
    if (runSequence === sequence) {
      isRunning.value = false
      timedOut.value = true
    }
  }, IDE_TIMEOUT_MS)
  try {
    const result = await problemApi.ideRun(slug.value, {
      language: languageRef.value,
      source: source.value,
      input,
    })
    if (runSequence === sequence) runResult.value = result
  } catch (error: unknown) {
    if (runSequence === sequence)
      errorMessage.value = getApiErrorMessage(error)
  } finally {
    clearTimeout(timeout)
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
  errorMessage.value = ''
  try {
    const detail = await problemApi.detail(slug.value)
    if (request !== loadRequest) return
    problem.value = detail
    const first = firstLanguageRef(detail) ?? ''
    languageRef.value = first
    const template = templateFor(detail, first)
    source.value = template ?? ''
    lastTemplate.value = source.value
    rebuildSampleTabs()
  } catch (error: unknown) {
    if (request === loadRequest) errorMessage.value = getApiErrorMessage(error)
  } finally {
    if (request === loadRequest) isLoading.value = false
  }
}

watch(slug, load)
watch(content, rebuildSampleTabs)
onMounted(load)
</script>

<template>
  <section class="page ide-page">
    <RouterLink
      class="back-link"
      :to="domainPath(`/problems/${slug}`)"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ problem?.slug }}
        </p>
        <h1>{{ $t('ide.title') }}</h1>
      </div>
      <button
        class="primary"
        type="button"
        :disabled="isRunning"
        @click="run"
      >
        {{ isRunning ? $t('ide.running') : $t('ide.run') }}
      </button>
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else-if="problem">
      <p
        v-if="errorMessage"
        class="card status-card ide-error"
      >
        {{ errorMessage }}
      </p>
      <p
        v-else-if="timedOut"
        class="card status-card ide-error"
      >
        {{ $t('ide.timeout') }}
      </p>

      <div class="ide-layout">
        <section class="card ide-statement">
          <h2>{{ content?.title ?? problem.slug }}</h2>
          <StatementRenderer
            v-if="content"
            :content="content"
          />
        </section>

        <section class="ide-panel">
          <div class="card ide-toolbar">
            <LanguagePicker
              ref="pickerRef"
              v-model="languageRef"
              :problem="problem"
              @change="onLanguageRefChange"
            />
          </div>
          <div class="card ide-editor">
            <CodeEditor
              v-model="source"
              :language="languageRef.split('/')[0] || 'cpp'"
            />
          </div>

          <div
            v-if="sampleTabs.length"
            class="card ide-io"
          >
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
                  </button>
                  <span
                    v-if="tab.removable"
                    class="ide-tab-remove"
                    role="button"
                    tabindex="0"
                    :title="$t('ide.removeSample')"
                    :aria-label="$t('ide.removeSample', { label: tab.label })"
                    @click.stop="removeSample(index)"
                    @keydown.enter.prevent="removeSample(index)"
                  >×</span>
                </div>
              </div>
              <button
                class="secondary small-button"
                type="button"
                @click="addSample"
              >
                + {{ $t('ide.addSample') }}
              </button>
            </div>
            <label class="ide-input">
              {{ $t('ide.input') }}
              <textarea
                v-model="sampleTabs[activeTab].input"
                rows="4"
                class="mono"
                spellcheck="false"
              />
            </label>
          </div>

          <div
            v-if="runResult"
            class="card ide-result"
          >
            <div class="ide-verdict">
              <VerdictBadge
                :verdict-code="runResult.verdict"
                size="sm"
              />
            </div>
            <template v-if="compileFailed">
              <h3>{{ $t('ide.compileError') }}</h3>
              <pre class="ide-stderr mono">{{ runResult.compileError || runResult.stderr }}</pre>
            </template>
            <template v-else>
              <h3>{{ $t('ide.stdout') }}</h3>
              <pre class="mono ide-stdout">{{ runResult.stdout }}</pre>
              <template v-if="runResult.stderr">
                <h3>{{ $t('ide.stderr') }}</h3>
                <pre class="ide-stderr mono">{{ runResult.stderr }}</pre>
              </template>
            </template>
          </div>
        </section>
      </div>
    </template>
    <!-- 切换语言且已有修改：确认替换为对应模板 -->
    <ConfirmDialog
      ref="confirmDialog"
      :title="$t('problemSubmit.switchTitle')"
      :message="$t('problemSubmit.switchReplace')"
      :confirm-label="$t('common.confirm')"
      danger
      @confirm="confirm"
      @cancel="onSwitchCancel"
    />
  </section>
</template>

<style scoped>
.ide-page {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ide-error {
  color: #e5484d;
}
.ide-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
  gap: 16px;
  align-items: start;
}
.ide-statement {
  min-width: 0;
  max-height: calc(100dvh - 120px);
  overflow-y: auto;
}
.ide-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.ide-toolbar {
  padding: 12px 16px;
}
.ide-editor {
  padding: 8px;
}
.ide-tabs-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 0 10px;
  flex-wrap: wrap;
}
.ide-tabs {
  margin: 0;
}
.ide-tab-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.ide-tab-remove {
  margin-left: 4px;
  padding: 0 4px;
  color: var(--muted);
  font-size: 0.9rem;
  cursor: pointer;
  line-height: 1;
}
.ide-tab-remove:hover {
  color: #e5484d;
}
.ide-input {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ide-input textarea {
  width: 100%;
  box-sizing: border-box;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-muted);
  color: inherit;
  resize: vertical;
}
.ide-result h3 {
  margin: 12px 0 6px;
  font-size: 0.92rem;
}
.ide-verdict {
  margin-bottom: 4px;
}
.ide-stdout,
.ide-stderr {
  margin: 0;
  padding: 10px;
  border-radius: 8px;
  white-space: pre-wrap;
  word-break: break-word;
  overflow-x: auto;
}
.ide-stdout {
  background: var(--surface-muted);
}
.ide-stderr {
  background: color-mix(in srgb, #e5484d 8%, transparent);
  color: #b3261e;
}
.ide-stdout.mono,
.ide-stderr.mono {
  font-family: monospace;
  font-size: 0.86rem;
}
@media (max-width: 960px) {
  .ide-layout {
    grid-template-columns: 1fr;
  }
}
</style>
