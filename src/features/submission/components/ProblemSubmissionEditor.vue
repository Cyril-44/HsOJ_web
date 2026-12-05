<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { NSelect } from 'naive-ui'
import { isAxiosError } from 'axios'
import type { ProblemDetail } from '../../problem/types'
import type { ContestRules } from '../../contest/types'
import type { TeamProfile } from '../../team/types'
import { contestApi } from '../../contest/api'
import { teamApi } from '../../team/api'
import { submissionApi } from '../api'
import { useAuthStore } from '../../auth/stores/auth'
import {
  loadSubmissionDraft,
  saveSubmissionDraft,
} from '../submission-draft'
import {
  loadPreferredSubmissionLanguage,
  savePreferredSubmissionLanguage,
} from '../submission-language'
import { submissionSourceError } from '../source-errors'
import { answerFiles, answersReady, type AnswerDraft } from '../answer-files'
import {
  SOURCE_LIMIT,
  isDualSource,
  submissionSources,
} from '../../problem/judge-config'
import {
  firstLanguageRef,
  isRefAllowed,
  refForFileName,
  resolvePreferredLanguageRef,
  templateFor,
} from '../../problem/problem-languages'
import { useLanguageTemplate } from '../../problem/use-language-template'
import { useNotificationMessage } from '../../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../../shared/api/http'
import { useDebouncedSearch } from '../../../shared/composables/useDebouncedSearch'
import CodeEditor from '../../../shared/components/CodeEditor.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import LanguagePicker from '../../problem/components/LanguagePicker.vue'
import JudgeConfigNotice from '../../problem/components/JudgeConfigNotice.vue'
import OutputAnswerEditor from './OutputAnswerEditor.vue'

const props = defineProps<{
  problem: ProblemDetail
  contest?: ContestRules | null
  contestId?: string
  virtualId?: string
  contestLabel?: string
  compact?: boolean
}>()
const router = useRouter()
const { t } = useI18n()
const auth = useAuthStore()
const problem = computed(() => props.problem)
const inContest = computed(() => Boolean(props.contestId && props.contestLabel))
const outputOnly = computed(
  () => problem.value.currentRevision.typeCode === 'output_only',
)
const dualSource = computed(() =>
  isDualSource(
    problem.value.currentRevision.typeCode,
    problem.value.currentRevision.typeConfig,
  ),
)
const languageRef = ref('')
const source = ref('')
const partnerSource = ref('')
const teamId = ref('')
const teams = ref<TeamProfile[]>([])
const teamQuery = ref('')
const openSource = ref(auth.user?.defaultCodeOpen ?? false)
const isPublic = ref(false)
const answers = ref<AnswerDraft[]>([])
const submissionFiles = computed(() => problem.value.submissionFiles ?? [])
const answersBusy = ref(false)
const isSubmitting = ref(false)
const fileReads = ref(0)
const advancedEditor = ref(
  localStorage.getItem('oj.submission.disableAdvancedEditor') !== 'true',
)
const sourceFileInput = ref<HTMLInputElement | null>(null)
const partnerFileInput = ref<HTMLInputElement | null>(null)
const answerEditor = ref<InstanceType<typeof OutputAnswerEditor> | null>(null)
const pickerRef = ref<InstanceType<typeof LanguagePicker> | null>(null)
const confirmDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const errorMessage = useNotificationMessage('error')
const fileMessage = useNotificationMessage('success')
const { confirmVisible, lastTemplate, switchTo: switchTemplateTo, confirm: confirmTemplate, cancel } =
  useLanguageTemplate(() => problem.value, source, languageRef, partnerSource)
const editorLanguage = computed(
  () => languageRef.value.split('/')[0] || 'plaintext',
)
const canSubmit = computed(
  () =>
    !isSubmitting.value &&
    !answersBusy.value &&
    !fileReads.value &&
    (!inContest.value || props.contest?.permissions?.submit === true) &&
    (outputOnly.value
      ? answersReady(answers.value)
      : isRefAllowed(problem.value, languageRef.value)),
)
const canRun = computed(
  () =>
    !outputOnly.value &&
    !dualSource.value &&
    !fileReads.value &&
    isRefAllowed(problem.value, languageRef.value) &&
    !!source.value.trim(),
)
const sampleSource = computed(() => ({
  language: languageRef.value,
  source: source.value,
}))
let mounted = true
let teamGeneration = 0
let fileGeneration = [0, 0]
let draftTimer: ReturnType<typeof setTimeout> | undefined
let lastSavedSnapshot = ''

function currentDraftSnapshot(): string {
  return JSON.stringify([
    languageRef.value,
    source.value,
    dualSource.value ? partnerSource.value : '',
  ])
}

function persistDraftNow() {
  if (draftTimer !== undefined) {
    clearTimeout(draftTimer)
    draftTimer = undefined
  }
  const value = problem.value
  if (
    !value?.slug ||
    value.currentRevision.typeCode === 'output_only' ||
    !isRefAllowed(value, languageRef.value)
  )
    return
  const snapshot = currentDraftSnapshot()
  if (snapshot === lastSavedSnapshot) return
  if (
    saveSubmissionDraft(auth.user?.id, value.slug, {
      languageRef: languageRef.value,
      source: source.value,
      ...(dualSource.value ? { partnerSource: partnerSource.value } : {}),
    })
  ) {
    lastSavedSnapshot = snapshot
  }
}

function scheduleDraftSave() {
  const value = problem.value
  if (
    !value?.slug ||
    value.currentRevision.typeCode === 'output_only' ||
    !isRefAllowed(value, languageRef.value)
  )
    return
  if (currentDraftSnapshot() === lastSavedSnapshot) return
  if (draftTimer !== undefined) clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    draftTimer = undefined
    persistDraftNow()
  }, 200)
}

function switchTo(next: string): boolean {
  const applied = switchTemplateTo(next)
  if (applied) persistDraftNow()
  return applied
}

function confirm() {
  confirmTemplate()
  persistDraftNow()
}

watch(
  () => props.problem,
  (value) => {
    if (draftTimer !== undefined) {
      clearTimeout(draftTimer)
      draftTimer = undefined
    }
    const isOutput = value.currentRevision.typeCode === 'output_only'
    const isDual = isDualSource(
      value.currentRevision.typeCode,
      value.currentRevision.typeConfig,
    )
    const first = firstLanguageRef(value) ?? ''
    const saved = isOutput
      ? null
      : loadSubmissionDraft(auth.user?.id, value.slug)
    if (saved && isRefAllowed(value, saved.languageRef)) {
      languageRef.value = saved.languageRef
      source.value = saved.source
      const fallbackTemplate = templateFor(value, saved.languageRef) ?? ''
      partnerSource.value = isDual
        ? (saved.partnerSource ?? fallbackTemplate)
        : saved.source
      lastTemplate.value = fallbackTemplate
    } else {
      const preferred = isOutput
        ? null
        : loadPreferredSubmissionLanguage(auth.user?.id)
      const initial = isOutput
        ? ''
        : (resolvePreferredLanguageRef(value, preferred) ?? first ?? '')
      languageRef.value = initial
      source.value = isOutput ? '' : (templateFor(value, initial) ?? '')
      partnerSource.value = source.value
      lastTemplate.value = source.value
    }
    lastSavedSnapshot = currentDraftSnapshot()
  },
  { immediate: true },
)
watch([languageRef, source, partnerSource], () => {
  scheduleDraftSave()
})
watch(confirmVisible, (visible) => {
  if (visible) confirmDialog.value?.show()
})
function cancelLanguage() {
  cancel()
  pickerRef.value?.reset()
}
function persistEditorPreference() {
  localStorage.setItem(
    'oj.submission.disableAdvancedEditor',
    String(!advancedEditor.value),
  )
}

function changeOpenSource(event: Event) {
  openSource.value = (event.target as HTMLInputElement).checked
  if (openSource.value) isPublic.value = true
}
async function loadTeams() {
  if (inContest.value) return
  const run = ++teamGeneration
  try {
    const result = await teamApi.list({
      scope: 'joined',
      q: teamQuery.value.trim() || undefined,
      page: 1,
      pageSize: 30,
    })
    if (!mounted || run !== teamGeneration) return
    const selected = teams.value.find((item) => item.id === teamId.value)
    teams.value =
      selected && !result.items.some((item) => item.id === selected.id)
        ? [selected, ...result.items]
        : result.items
  } catch (cause) {
    if (mounted && run === teamGeneration)
      errorMessage.value = getApiErrorMessage(cause)
  }
}
watch(
  teamQuery,
  () => {
    teamGeneration++
  },
  { flush: 'sync' },
)
useDebouncedSearch(teamQuery, 300, () => void loadTeams())
onMounted(() => {
  window.addEventListener('beforeunload', persistDraftNow)
  void loadTeams()
})
onBeforeUnmount(() => {
  persistDraftNow()
  window.removeEventListener('beforeunload', persistDraftNow)
  mounted = false
  teamGeneration++
  fileGeneration = fileGeneration.map((value) => value + 1)
})
async function uploadSourceFile(event: Event, partner = false) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const index = partner ? 1 : 0
  const run = ++fileGeneration[index]
  errorMessage.value = ''
  fileMessage.value = ''
  if (file.size > SOURCE_LIMIT) {
    errorMessage.value = t('problemSubmit.sourceTooLarge', {
      size: Math.ceil(file.size / 1024),
    })
    return
  }
  fileReads.value++
  try {
    const text = await file.text()
    if (!mounted || run !== fileGeneration[index]) return
    const next = refForFileName(problem.value, file.name)
    if (next) languageRef.value = next
    if (partner) partnerSource.value = text
    else source.value = text
    persistDraftNow()
    fileMessage.value = t('problemSubmit.sourceRead', {
      name: file.name,
      size: file.size,
    })
  } catch {
    if (mounted && run === fileGeneration[index])
      errorMessage.value = t('problemSubmit.sourceReadFailed')
  } finally {
    if (mounted) fileReads.value--
  }
}
async function submit() {
  if (!canSubmit.value) return
  errorMessage.value = ''
  if (outputOnly.value) {
    isSubmitting.value = true
    try {
      const result = inContest.value
        ? props.virtualId
          ? await contestApi.submitVirtualAnswers(
              props.contestId!,
              props.virtualId,
              { problemLabel: props.contestLabel! },
              answerFiles(answers.value),
            )
          : await contestApi.submitAnswers(
              props.contestId!,
              { problemLabel: props.contestLabel! },
              answerFiles(answers.value),
            )
        : await submissionApi.createAnswers(
            {
              problemSlug: problem.value.slug,
              ...(teamId.value ? { teamId: teamId.value } : {}),
              openSource: isPublic.value && openSource.value,
              isPublic: isPublic.value,
              reason: t('submission.reasons.submit'),
            },
            answerFiles(answers.value),
          )
      if (mounted) await router.push(`/submissions/${result.id}`)
    } catch (error) {
      if (mounted)
        errorMessage.value =
          error instanceof Error && error.message.startsWith('outputAnswers.')
            ? t(error.message)
            : getApiErrorMessage(error)
    } finally {
      if (mounted) isSubmitting.value = false
    }
    return
  }
  if (!source.value.trim()) {
    errorMessage.value = t('problemSubmit.codeRequired')
    return
  }
  persistDraftNow()
  let sources: { source: string; partnerSource?: string }
  try {
    sources = submissionSources(
      problem.value.currentRevision.typeCode,
      problem.value.currentRevision.typeConfig ?? {},
      source.value,
      partnerSource.value,
    )
  } catch (error) {
    errorMessage.value = t(
      error instanceof Error ? error.message : 'judgeConfig.sourceSize',
    )
    return
  }
  isSubmitting.value = true
  try {
    const result = inContest.value
      ? props.virtualId
        ? await contestApi.submitVirtual(props.contestId!, props.virtualId, {
            problemLabel: props.contestLabel!,
            language: languageRef.value,
            ...sources,
          })
        : await contestApi.submit(props.contestId!, {
            problemLabel: props.contestLabel!,
            language: languageRef.value,
            ...sources,
          })
      : await submissionApi.create({
          problemSlug: problem.value.slug,
          language: languageRef.value,
          ...sources,
          ...(teamId.value ? { teamId: teamId.value } : {}),
          openSource: isPublic.value && openSource.value,
          isPublic: isPublic.value,
          reason: t('submission.reasons.submit'),
        })
    savePreferredSubmissionLanguage(auth.user?.id, languageRef.value)
    if (mounted) await router.push(`/submissions/${result.id}`)
  } catch (error) {
    if (!mounted) return
    const code = isAxiosError(error)
      ? (error.response?.data as { error?: { code?: string } })?.error?.code
      : undefined
    errorMessage.value =
      code === 'unsupported_language'
        ? t('problemSubmit.languageNotSupported')
        : submissionSourceError(error, sources.partnerSource !== undefined, t)
  } finally {
    if (mounted) isSubmitting.value = false
  }
}
defineExpose({ submit, canSubmit, isSubmitting, canRun, sampleSource })
</script>

<template>
  <div
    class="submission-entry"
    :class="{ 'submission-entry--compact': compact }"
  >
    <JudgeConfigNotice
      :type="problem.currentRevision.typeCode"
      :config="problem.currentRevision.typeConfig ?? {}"
    />
    <div class="submission-workspace">
      <form
        class="submit-options"
        @submit.prevent="submit"
      >
        <div
          v-if="!outputOnly && !compact"
          class="submit-toolbar-languages"
        >
          <span class="submit-language-label">{{ $t('problemSubmit.language') }}</span>
          <LanguagePicker
            ref="pickerRef"
            v-model="languageRef"
            :problem="problem"
            :disabled="isSubmitting"
            expanded
            @change="switchTo"
          />
        </div>
        <div class="submit-toolbar-row submit-toolbar-primary">
          <LanguagePicker
            v-if="!outputOnly && compact"
            ref="pickerRef"
            v-model="languageRef"
            :problem="problem"
            :disabled="isSubmitting"
            @change="switchTo"
          />
          <span
            v-else-if="outputOnly"
            class="answer-kind"
          >{{
            $t('outputAnswers.title')
          }}</span>
          <label
            v-if="!inContest"
            class="submission-domain"
          ><span>{{ $t('problemSubmit.submissionDomain') }}</span><NSelect
            v-model:value="teamId"
            filterable
            remote
            size="small"
            :disabled="isSubmitting"
            :options="[
              { value: '', label: t('problemSubmit.personal') },
              ...teams.map((team) => ({ value: team.id, label: team.name })),
            ]"
            :aria-label="$t('problemSubmit.submissionDomain')"
            @search="teamQuery = $event"
          /></label>
          <div class="submit-upload-actions">
            <template v-if="outputOnly">
              <button
                type="button"
                class="toolbar-upload"
                :disabled="isSubmitting || answersBusy"
                @click="answerEditor?.chooseFiles()"
              >
                {{ $t('outputAnswers.importFiles') }}
              </button><button
                type="button"
                class="toolbar-upload"
                :disabled="isSubmitting || answersBusy"
                @click="answerEditor?.chooseZip()"
              >
                {{ $t('outputAnswers.importZip') }}
              </button>
            </template>
            <template v-else>
              <button
                type="button"
                class="toolbar-upload"
                :disabled="isSubmitting"
                :title="$t('problemSubmit.uploadSourceHint')"
                @click="sourceFileInput?.click()"
              >
                {{ $t('problemSubmit.uploadSource')
                }}<template v-if="dualSource">
                  A
                </template>
              </button><button
                v-if="dualSource"
                type="button"
                class="toolbar-upload"
                :disabled="isSubmitting"
                :title="$t('judgeConfig.partnerProgram')"
                @click="partnerFileInput?.click()"
              >
                {{ $t('problemSubmit.uploadSource') }} B
              </button><input
                ref="sourceFileInput"
                type="file"
                hidden
                :aria-label="$t('judgeConfig.mainProgram')"
                @change="uploadSourceFile($event)"
              ><input
                v-if="dualSource"
                ref="partnerFileInput"
                type="file"
                hidden
                :aria-label="$t('judgeConfig.partnerProgram')"
                @change="uploadSourceFile($event, true)"
              >
            </template>
          </div>
        </div>
        <div class="submit-toolbar-row submit-toolbar-secondary">
          <span
            v-if="inContest"
            class="muted"
          >{{
            $t('contest.privateSubmission')
          }}</span>
          <template v-else>
            <label class="toolbar-check"><input
              v-model="isPublic"
              type="checkbox"
              :disabled="isSubmitting"
              @change="!isPublic && (openSource = false)"
            >{{ $t('submission.sharing.public') }}</label>
            <label class="toolbar-check"><input
              type="checkbox"
              :checked="isPublic && openSource"
              :disabled="isSubmitting"
              @change="changeOpenSource"
            >{{ $t('problemSubmit.openSource') }}</label>
          </template>
          <label class="toolbar-check"><input
            v-model="advancedEditor"
            type="checkbox"
            @change="persistEditorPreference"
          >{{ $t('problemSubmit.loadEditor') }}</label>
        </div>
      </form>
      <OutputAnswerEditor
        v-if="outputOnly"
        ref="answerEditor"
        v-model="answers"
        :names="submissionFiles"
        :disabled="isSubmitting"
        :advanced="advancedEditor"
        compact-toolbar
        @busy="answersBusy = $event"
      />
      <div
        v-else
        class="submission-editors"
        :class="{ dual: dualSource }"
      >
        <section class="editor-card">
          <h2 v-if="dualSource">
            A · {{ $t('judgeConfig.mainProgram') }}
          </h2>
          <CodeEditor
            v-if="advancedEditor"
            v-model="source"
            :language="editorLanguage"
          />
          <textarea
            v-else
            v-model="source"
            class="plain-code-editor"
            spellcheck="false"
            :aria-label="
              dualSource
                ? $t('judgeConfig.mainProgram')
                : $t('problem.submitCode')
            "
          />
        </section>
        <section
          v-if="dualSource"
          class="editor-card"
        >
          <h2>B · {{ $t('judgeConfig.partnerProgram') }}</h2>
          <CodeEditor
            v-if="advancedEditor"
            v-model="partnerSource"
            :language="editorLanguage"
          />
          <textarea
            v-else
            v-model="partnerSource"
            class="plain-code-editor"
            spellcheck="false"
            :aria-label="$t('judgeConfig.partnerProgram')"
          />
        </section>
      </div>
    </div>
    <ConfirmDialog
      ref="confirmDialog"
      :title="$t('problemSubmit.switchTitle')"
      :message="$t('problemSubmit.switchReplace')"
      :confirm-label="$t('common.confirm')"
      danger
      @confirm="confirm"
      @cancel="cancelLanguage"
    />
  </div>
</template>

<style scoped>
.submission-entry {
  min-width: 0;
}
.submission-entry :deep(.judge-notice) {
  margin: 0 0 10px;
  padding: 10px 12px;
  font-size: 12px;
}
.submission-entry :deep(.judge-notice p) {
  margin: 3px 0;
}
.submission-workspace {
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 5px;
  overflow: hidden;
  background: var(--surface);
}
.submit-options {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
  margin: 0;
  padding: 0;
  border: 0;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.submit-toolbar-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 6px 10px;
  overflow-x: auto;
  white-space: nowrap;
}
.submit-toolbar-primary {
  min-height: 44px;
}
.submit-toolbar-languages {
  display: flex;
  min-width: 0;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}
.submit-language-label {
  flex: none;
  padding-top: 6px;
  font-size: 12px;
  color: var(--muted);
}
.submit-toolbar-secondary {
  gap: 20px;
  min-height: 32px;
  padding-block: 5px;
  background: var(--surface-muted);
}
.submit-toolbar-row > * {
  flex: none;
}
.submission-domain {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--muted);
}
.submission-domain :deep(.n-select) {
  width: 170px;
  font-size: 13px;
}
.contest-domain {
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text);
  font-size: 13px;
}
.toolbar-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
}
.toolbar-check input {
  margin: 0;
  accent-color: var(--primary);
}
.submit-upload-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}
.toolbar-upload {
  height: 30px;
  padding: 4px 8px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: transparent;
  color: var(--primary);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}
.toolbar-upload:hover {
  background: var(--primary-soft);
}
.toolbar-upload:disabled {
  opacity: 0.5;
  cursor: default;
}
.answer-kind {
  font-size: 13px;
  font-weight: 600;
}
.submission-editors {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
}
.submission-editors.dual {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.editor-card {
  min-width: 0;
  margin: 0;
  padding: 0;
}
.editor-card + .editor-card {
  border-left: 1px solid var(--border);
}
.editor-card h2 {
  margin: 0;
  padding: 7px 10px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-muted);
  font-size: 12px;
  font-weight: 500;
}
.plain-code-editor {
  display: block;
  width: 100%;
  height: 480px;
  min-height: 320px;
  margin: 0;
  padding: 12px;
  resize: vertical;
  border: 0;
  border-radius: 0;
  background: var(--surface);
  color: var(--text);
  font-family: ui-monospace, monospace;
  font-size: 13px;
  line-height: 1.6;
  outline-offset: -2px;
}
.editor-card :deep(.code-editor) {
  min-height: 480px;
  height: 480px;
}
.submission-entry--compact .plain-code-editor,
.submission-entry--compact :deep(.code-editor) {
  height: clamp(240px, calc(100dvh - 430px), 600px);
  min-height: 240px;
}
.submission-workspace :deep(.answer-editor) {
  padding: 10px;
}
@media (max-width: 800px) {
  .submission-editors.dual {
    grid-template-columns: minmax(0, 1fr);
  }
  .editor-card + .editor-card {
    border-left: 0;
    border-top: 1px solid var(--border);
  }
}
</style>
