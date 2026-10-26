<script setup lang="ts">
import { notify } from '../../../shared/notifications/notifications'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type {
  SubmissionArtifact,
  SubmissionArtifacts,
  SubmissionCasePreview,
  SubmissionCaseResult,
  SubmissionSubtaskResult,
} from '../types'
import VerdictBadge from '../../../shared/components/VerdictBadge.vue'
import { downloadFile } from '../../file/api'
import { getApiErrorMessage } from '../../../shared/api/http'
import { submissionApi } from '../api'
import { useI18n } from 'vue-i18n'

/**
 * 测试点结果列表：按子任务（测试点分组）分组渲染，
 * 每行折叠态显示 序号/状态徽标/得分/耗时/内存，展开（下拉）后显示
 * 持久化文件与有界记录（输出、stderr、checker 提供 1KiB 预览）。
 * 输入和答案仅提供受权限检查的文件引用。后端按题型返回子集，前端按
 * 存在性渲染——传统题 input/output/answer/stderr/checker，交互题
 * feed/output/stderr/checker（交互输入 + 选手输出），提交答案题
 * answer/output/checker，通信题 input/answer/stageAOutput/output/stderr/checker。
 */
const props = defineProps<{
  filesAvailable?: boolean
  cases: SubmissionCaseResult[]
  subtaskResults?: SubmissionSubtaskResult[]
  /** 下载文件名用：题号（problem slug）。 */
  problemSlug: string
  /** 下载文件名用：选手输出文件以提交 UUID 命名。 */
  submissionId: string
  revisionId: string
  /** 测试数据可能已更新：历史评测记录不提供输入/答案下载。 */
  testdataDownloads?: boolean
}>()

const expandedCaseIds = ref<Set<string>>(new Set())
const filePreviews = ref<Record<string, SubmissionCasePreview>>({})
const loadingPreviews = ref(new Set<string>())
const failedPreviews = ref(new Set<string>())
const controller = new AbortController()
const { t } = useI18n()
onBeforeUnmount(() => controller.abort())

async function loadPreviews(caseId: string) {
  if (props.filesAvailable === false) return
  const item = props.cases.find((item) => item.caseId === caseId)
  if (
    !item?.artifacts ||
    isCompilationCase(item) ||
    ['queued', 'running', 'pending'].includes(item.status) ||
    loadingPreviews.value.has(caseId) ||
    filePreviews.value[caseId]
  )
    return
  loadingPreviews.value.add(caseId)
  failedPreviews.value.delete(caseId)
  try {
    const data = await submissionApi.casePreviews(
      props.submissionId,
      props.revisionId,
      caseId,
      controller.signal,
    )
    if (!data.artifacts) throw new Error('Missing case previews')
    filePreviews.value[caseId] = data
  } catch {
    if (!controller.signal.aborted) failedPreviews.value.add(caseId)
  } finally {
    loadingPreviews.value.delete(caseId)
  }
}

watch(
  () => props.cases,
  () => {
    for (const id of expandedCaseIds.value) void loadPreviews(id)
  },
)

function artifactOf(
  item: SubmissionCaseResult,
  key: keyof SubmissionArtifacts,
): SubmissionArtifact | undefined {
  const stored = item.artifacts?.[key]
  const preview = filePreviews.value[item.caseId]?.artifacts[key]
  return stored && preview?.status === 'ready'
    ? { ...stored, ...preview }
    : stored
}

function previewText(
  item: SubmissionCaseResult,
  key: keyof SubmissionArtifacts,
): string {
  const preview = filePreviews.value[item.caseId]?.artifacts[key]
  if (preview?.status === 'forbidden')
    return t('submission.artifact.previewForbidden')
  if (preview?.status === 'unavailable')
    return t('submission.artifact.previewUnavailable')
  const value = artifactOf(item, key)?.preview
  if (value !== undefined) return value || t('submission.artifact.emptyFile')
  if (loadingPreviews.value.has(item.caseId)) return t('common.loading')
  if (failedPreviews.value.has(item.caseId))
    return t('submission.artifact.previewUnavailable')
  return t('submission.artifact.noPreview')
}

/** 分数展示：去掉多余的尾零（点数制可能是 33.33 这类小数）。 */
function formatScore(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}

type Group = {
  name: string
  ordinal: number
  cases: SubmissionCaseResult[]
  score: number
  maxScore: number | undefined
}

const groups = computed<Group[]>(() => {
  const byGroup = new Map<string, Group>()
  const fallbackName = ''
  for (const item of props.cases) {
    const name = item.groupName ?? fallbackName
    const ordinal = item.groupOrdinal ?? 0
    let group = byGroup.get(name)
    if (!group) {
      // 服务端子任务得分优先；缺失时前端按用例求和兜底。
      const server = props.subtaskResults?.find((entry) => entry.name === name)
      group = {
        name,
        ordinal,
        cases: [],
        score: server?.score ?? 0,
        maxScore: server?.maxScore,
      }
      byGroup.set(name, group)
    }
    group.cases.push(item)
  }
  for (const group of byGroup.values()) {
    const server = props.subtaskResults?.find(
      (entry) => entry.name === group.name,
    )
    if (!server) {
      group.score = group.cases.reduce(
        (sum, item) => sum + (item.score ?? 0),
        0,
      )
      if (group.cases.every((item) => item.maxScore !== undefined)) {
        group.maxScore = group.cases.reduce(
          (sum, item) => sum + (item.maxScore ?? 0),
          0,
        )
      }
    }
    group.cases.sort((a, b) => a.caseNo - b.caseNo)
  }
  return Array.from(byGroup.values()).sort((a, b) => a.ordinal - b.ordinal)
})

function toggleExpand(caseId: string) {
  if (props.filesAvailable === false) return
  const next = new Set(expandedCaseIds.value)
  if (next.has(caseId)) next.delete(caseId)
  else next.add(caseId)
  expandedCaseIds.value = next
  if (next.has(caseId)) void loadPreviews(caseId)
}

function retryPreviews(caseId: string) {
  delete filePreviews.value[caseId]
  void loadPreviews(caseId)
}

function previewsFailed(caseId: string) {
  return (
    failedPreviews.value.has(caseId) ||
    Object.values(filePreviews.value[caseId]?.artifacts ?? {}).some(
      (item) => item?.status === 'unavailable',
    )
  )
}

/** 工件展示目录（仅渲染存在的工件，label 由 i18n 提供）。 */
const ARTIFACT_FIELDS: Array<{
  key: keyof NonNullable<SubmissionCaseResult['artifacts']>
  labelKey: string
}> = [
  { key: 'input', labelKey: 'submission.artifact.input' },
  { key: 'feed', labelKey: 'submission.artifact.feed' },
  { key: 'stageAOutput', labelKey: 'workspaceUpdates.stageA' },
  { key: 'output', labelKey: 'submission.artifact.output' },
  { key: 'answer', labelKey: 'submission.artifact.answer' },
  { key: 'stderr', labelKey: 'submission.artifact.stderr' },
  { key: 'checkerOutput', labelKey: 'submission.artifact.checkerOutput' },
]

function isCompilationCase(item: SubmissionCaseResult) {
  return (item.verdictCode ?? item.verdict) === 'compile_error'
}

function artifactsOf(item: SubmissionCaseResult) {
  if (isCompilationCase(item)) return []
  return ARTIFACT_FIELDS.filter(
    (field) =>
      (artifactOf(item, field.key) as SubmissionArtifact | undefined) !==
      undefined,
  )
}

/** 输入/答案引用自测试数据；历史评测的这两类文件不提供下载。 */
function downloadable(item: SubmissionCaseResult, key: string): boolean {
  if (
    !item.artifacts?.[
      key as keyof NonNullable<SubmissionCaseResult['artifacts']>
    ]?.fileId
  )
    return false
  if (props.testdataDownloads !== false) return true
  return !['input', 'answer'].includes(key)
}

/** 文件名安全化：路径分隔符、空白与控制字符压成下划线。 */
function filenameSafe(value: string): string {
  return (
    value.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '') ||
    'x'
  )
}

/**
 * 下载命名规则（统一约定）：
 * - 测试数据（输入/答案）：`题号_组名_测试点号.in` / `.ans`；
 * - 选手输出：`提交UUID_测试点号.out`；
 * - 其余（stderr/checker）：`题号_组名_测试点号.stderr.txt` / `.checker.txt`。
 */
function downloadName(item: SubmissionCaseResult, key: string): string {
  if (key === 'output')
    return `${filenameSafe(props.submissionId)}_${item.caseNo}.out`
  if (key === 'stageAOutput')
    return `${filenameSafe(props.submissionId)}_${item.caseNo}.a.out`
  const base = [
    filenameSafe(props.problemSlug),
    filenameSafe(item.groupName ?? 'case'),
    item.caseNo,
  ].join('_')
  switch (key) {
    case 'input':
    case 'feed': // 交互题的交互输入流，同样按输入命名
      return `${base}.in`
    case 'answer':
      return `${base}.ans`
    case 'stderr':
      return `${base}.stderr.txt`
    default:
      return `${base}.checker.txt`
  }
}

async function download(
  artifact: SubmissionArtifact,
  item: SubmissionCaseResult,
  key: string,
) {
  if (!artifact.fileId) return
  try {
    await downloadFile(
      artifact.fileId,
      downloadName(item, key),
      ['input', 'answer'].includes(key) ? 'testdata' : 'userdata',
    )
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}

function formatMemory(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} GiB`
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MiB`
  return `${kb} KiB`
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${bytes} B`
}
</script>

<template>
  <div class="case-list">
    <section
      v-for="group in groups"
      :key="group.name || 'default'"
      class="card case-group"
    >
      <header class="case-group-head">
        <strong class="case-group-name">
          {{ group.name || $t('submission.defaultGroup') }}
        </strong>
        <span class="case-group-score">
          {{ formatScore(group.score) }}
          <template v-if="group.maxScore !== undefined">
            / {{ formatScore(group.maxScore) }}
          </template>
          pts
        </span>
      </header>

      <div
        v-for="item in group.cases"
        :key="item.caseId"
        class="case-item"
        :class="{
          'case-item--open': expandedCaseIds.has(item.caseId),
          'case-item--running': item.status === 'running',
        }"
      >
        <!-- 折叠行：点击展开详情 -->
        <button
          class="case-row"
          type="button"
          :disabled="filesAvailable === false"
          @click="toggleExpand(item.caseId)"
        >
          <span class="mono case-no">#{{ item.caseNo }}</span>
          <VerdictBadge
            size="sm"
            :verdict-code="item.verdictCode"
            :verdict="item.verdict"
            :status="item.status"
          />
          <span class="case-score">
            {{ formatScore(item.score) }}
            <template v-if="item.maxScore !== undefined"
              >/ {{ formatScore(item.maxScore) }}</template
            >
            pts
          </span>
          <span
            class="case-stat"
            :title="
              item.stageATimeMs !== undefined
                ? $t('submission.communicationTiming', {
                    a: item.stageATimeMs,
                    b: item.stageBTimeMs ?? 0,
                    total: item.timeMs,
                  })
                : undefined
            "
            >{{ item.timeMs }} ms</span
          >
          <span class="case-stat">{{ formatMemory(item.memoryKb) }}</span>
          <span
            v-if="filesAvailable !== false"
            class="case-toggle"
            aria-hidden="true"
            >{{ expandedCaseIds.has(item.caseId) ? '▴' : '▾' }}</span
          >
        </button>

        <!-- 展开详情：持久化工件（1KiB 截断预览 + 下载） -->
        <div
          v-if="filesAvailable !== false && expandedCaseIds.has(item.caseId)"
          class="case-detail"
        >
          <p
            v-if="item.stageATimeMs !== undefined"
            class="communication-timing"
          >
            {{
              $t('submission.communicationTiming', {
                a: item.stageATimeMs,
                b: item.stageBTimeMs ?? 0,
                total: item.timeMs,
              })
            }}
          </p>
          <p
            v-if="props.testdataDownloads === false"
            class="muted history-download-note"
          >
            {{ $t('submission.artifact.historyDownloadsDisabled') }}
          </p>
          <pre
            v-if="item.message && !isCompilationCase(item)"
            class="case-message"
            role="status"
            >{{ item.message }}</pre>
          <p
            v-if="item.checkerMessage && !isCompilationCase(item)"
            class="case-checker-message"
          >
            checker: {{ item.checkerMessage }}
          </p>
          <p v-if="item.exitCode !== 0" class="muted">
            exit={{ item.exitCode
            }}<template v-if="item.signal"> signal={{ item.signal }} </template>
            <template v-if="item.sandbox"> · {{ item.sandbox }} </template>
          </p>

          <button
            v-if="previewsFailed(item.caseId)"
            class="small-button"
            type="button"
            :disabled="loadingPreviews.has(item.caseId)"
            @click="retryPreviews(item.caseId)"
          >
            {{ $t('submission.artifact.retryPreview') }}
          </button>
          <div class="case-artifacts">
            <div
              v-for="field in artifactsOf(item)"
              :key="field.key"
              class="case-artifact"
            >
              <div class="case-artifact-head">
                <strong>{{
                  $t(
                    field.key === 'output' && item.artifacts?.stageAOutput
                      ? 'workspaceUpdates.stageB'
                      : field.labelKey,
                  )
                }}</strong>
                <span
                  v-if="
                    artifactOf(item, field.key)?.bytes !== undefined ||
                    artifactOf(item, field.key)?.captureTruncated ||
                    artifactOf(item, field.key)?.truncated
                  "
                  class="muted"
                >
                  {{ formatBytes(artifactOf(item, field.key)?.bytes) }}
                  <template
                    v-if="artifactOf(item, field.key)?.captureTruncated"
                  >
                    · {{ $t('workspaceUpdates.captureTruncated') }}</template
                  >
                  <template v-if="artifactOf(item, field.key)?.truncated">
                    · {{ $t('submission.artifact.truncated') }}
                  </template>
                </span>
                <button
                  v-if="downloadable(item, field.key)"
                  class="small-button"
                  type="button"
                  @click="
                    download(item.artifacts![field.key]!, item, field.key)
                  "
                >
                  {{
                    $t(
                      ['input', 'answer'].includes(field.key)
                        ? 'files.downloadTestdata'
                        : artifactOf(item, field.key)?.captureTruncated
                          ? 'workspaceUpdates.downloadRecorded'
                          : 'submission.artifact.download',
                    )
                  }}
                </button>
              </div>
              <pre class="mono case-artifact-preview">{{
                previewText(item, field.key)
              }}</pre>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.case-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.case-group {
  padding: 10px 14px;
  min-width: 0;
}

.case-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 0 8px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 10%, transparent);
}

.case-group-name {
  font-size: 14px;
}

.case-group-score {
  font-size: 14px;
  font-weight: 600;
  color: #4c6ef5;
}

.case-item--running {
  background: color-mix(in srgb, var(--accent, #4c6ef5) 8%, transparent);
  box-shadow: inset 3px 0 var(--accent, #4c6ef5);
}

.case-item--open {
  background: color-mix(in srgb, currentColor 3%, transparent);
  border-radius: 8px;
}

.case-row {
  display: grid;
  grid-template-columns: 44px 150px 110px 90px 110px 24px;
  gap: 8px;
  align-items: center;
  width: 100%;
  padding: 8px 6px;
  font: inherit;
  color: inherit;
  background: none;
  border: none;
  cursor: pointer;
  text-align: left;
}

.case-row:disabled {
  opacity: 1;
  cursor: default;
}

.case-no {
  font-weight: 600;
}

.case-score {
  font-size: 13px;
  font-weight: 600;
}

.case-stat {
  font-size: 13px;
  opacity: 0.8;
}

.case-toggle {
  opacity: 0.6;
  text-align: center;
}

.case-detail {
  padding: 4px 6px 12px;
  border-top: 1px dashed color-mix(in srgb, currentColor 15%, transparent);
}

.history-download-note {
  font-size: 12px;
  margin: 6px 0 0;
}

.case-checker-message {
  font-size: 13px;
  margin: 8px 0 4px;
  color: #b8860b;
}

.case-artifacts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: 10px;
  margin-top: 8px;
}

.case-artifact {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.case-artifact-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.case-artifact-head > strong {
  flex: 1;
}
.case-artifact-head > .muted {
  order: 2;
  flex-basis: 100%;
  font-size: 12px;
}
.case-artifact-head > button {
  flex-shrink: 0;
}

.case-artifact-preview {
  margin: 0;
  padding: 8px 10px;
  font-size: 12px;
  max-height: 200px;
  overflow: auto;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  background: color-mix(in srgb, currentColor 4%, transparent);
  white-space: pre-wrap;
  word-break: break-all;
}
.case-message {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--danger, #e5484d);
}
@media (max-width: 700px) {
  .case-row {
    grid-template-columns: 32px minmax(0, 1fr) auto 20px;
  }
  .case-no {
    grid-column: 1;
    grid-row: 1 / 3;
  }
  .case-row > :nth-child(2) {
    grid-column: 2;
    grid-row: 1;
  }
  .case-score {
    grid-column: 3;
    grid-row: 1;
  }
  .case-row > :nth-child(4) {
    grid-column: 2;
    grid-row: 2;
  }
  .case-row > :nth-child(5) {
    grid-column: 3;
    grid-row: 2;
  }
  .case-toggle {
    grid-column: 4;
    grid-row: 1 / 3;
  }
}
</style>
