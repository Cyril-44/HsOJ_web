<script setup lang="ts">
import { notify } from '../../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../../shared/api/http'
import { downloadBlob, downloadFile } from '../../file/api'
import { downloadQueue, isDownloadCancelled } from '../../file/download-jobs'
import { submissionApi } from '../api'
import { useI18n } from 'vue-i18n'
import type {
  SubmissionArtifact,
  SubmissionCasePreview,
  SubmissionCaseResult,
} from '../types'

const props = defineProps<{
  item: SubmissionCaseResult
  previews?: SubmissionCasePreview
  loading?: boolean
  failed?: boolean
  problemSlug: string
  submissionId: string
  revisionId: string
  testdataDownloads?: boolean
}>()

const emit = defineEmits<{
  retry: []
}>()

const { t } = useI18n()

/** Artifacts are filtered by presence: each problem type returns its own subset. */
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

function artifactOf(
  item: SubmissionCaseResult,
  key: keyof NonNullable<SubmissionCaseResult['artifacts']>,
): SubmissionArtifact | undefined {
  const stored = item.artifacts?.[key]
  const preview = props.previews?.artifacts[key]
  return stored && preview?.status === 'ready'
    ? { ...stored, ...preview }
    : stored
}

function previewText(
  item: SubmissionCaseResult,
  key: keyof NonNullable<SubmissionCaseResult['artifacts']>,
): string {
  const preview = props.previews?.artifacts[key]
  if (preview?.status === 'forbidden')
    return t('submission.artifact.previewForbidden')
  if (preview?.status === 'unavailable')
    return t('submission.artifact.previewUnavailable')
  const value = artifactOf(item, key)?.preview
  if (value !== undefined) return value || t('submission.artifact.emptyFile')
  if (props.loading) return ''
  if (props.failed) return t('submission.artifact.previewUnavailable')
  return t('submission.artifact.noPreview')
}

function artifactsOf(item: SubmissionCaseResult) {
  if (isCompilationCase(item)) return []
  return ARTIFACT_FIELDS.filter(
    (field) =>
      (artifactOf(item, field.key) as SubmissionArtifact | undefined) !==
      undefined,
  )
}

/** Test data uses a per-artifact server capability; temporary legacy files use UUID downloads. */
function downloadable(item: SubmissionCaseResult, key: string): boolean {
  const artifact = item.artifacts?.[
    key as keyof NonNullable<SubmissionCaseResult['artifacts']>
  ]
  if (!artifact) return false
  if (!['input', 'answer'].includes(key)) return Boolean(artifact.fileId)
  // This capability comes from the authenticated, submission-bound preview
  // response and is scoped to this exact pinned revision/artifact.
  if (props.previews?.artifacts[key as keyof SubmissionCasePreview['artifacts']]?.downloadable)
    return true
  // Keep the existing owner/admin raw-file path for current revisions.
  return props.testdataDownloads === true && Boolean(artifact.fileId)
}

function testdataDownloadUnavailable(): boolean {
  return props.testdataDownloads === false && !(['input', 'answer'] as const).some(
    (key) => props.previews?.artifacts[key]?.downloadable,
  )
}

function filenameSafe(value: string): string {
  return (
    value.replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^[_.-]+|[_.-]+$/g, '') ||
    'x'
  )
}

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
    case 'feed':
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
  const testdataAuthorized = ['input', 'answer'].includes(key) && Boolean(
    props.previews?.artifacts[key as keyof SubmissionCasePreview['artifacts']]?.downloadable,
  )
  if (!testdataAuthorized && !artifact.fileId) return
  try {
    const filename = downloadName(item, key)
    if (testdataAuthorized) {
      const blob = await downloadQueue.run(
        { filename },
        async ({ signal, reportProgress }) => {
          const response = await submissionApi.downloadTestdata(
            props.submissionId,
            props.revisionId,
            item.caseId,
            key as 'input' | 'answer',
            { signal, onProgress: reportProgress },
          )
          return response.blob()
        },
      )
      await downloadBlob(blob, filename)
      return
    }
    if (!artifact.fileId) return
    await downloadFile(
      artifact.fileId,
      filename,
      ['input', 'answer'].includes(key) ? 'testdata' : 'userdata',
    )
  } catch (error) {
    if (!isDownloadCancelled(error)) notify(getApiErrorMessage(error), 'error')
  }
}

function formatBytes(bytes?: number): string {
  if (bytes === undefined) return ''
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${bytes} B`
}
</script>

<template>
  <div class="case-detail">
    <p v-if="item.stageATimeMs !== undefined" class="communication-timing">
      {{
        $t('submission.communicationTiming', {
          a: item.stageATimeMs,
          b: item.stageBTimeMs ?? 0,
          total: item.timeMs,
        })
      }}
    </p>
    <p
      v-if="testdataDownloadUnavailable()"
      class="muted history-download-note"
    >
      {{ $t('submission.artifact.testdataDownloadsDisabled') }}
    </p>
    <pre
      v-if="
        item.message &&
        !isCompilationCase(item) &&
        (!item.artifacts?.checkerOutput || item.message !== item.checkerMessage)
      "
      class="case-message"
      role="status"
      >{{ item.message }}</pre>
    <p v-if="item.exitCode !== 0" class="muted">
      exit={{ item.exitCode
      }}<template v-if="item.signal"> signal={{ item.signal }} </template>
      <template v-if="item.sandbox"> · {{ item.sandbox }} </template>
    </p>

    <button
      v-if="
        props.failed ||
        Object.values(props.previews?.artifacts ?? {}).some(
          (artifact) => artifact?.status === 'unavailable',
        )
      "
      class="small-button"
      type="button"
      :disabled="props.loading"
      @click="emit('retry')"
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
            <template v-if="artifactOf(item, field.key)?.captureTruncated">
              · {{ $t('workspaceUpdates.captureTruncated') }}</template
            >
            <template v-if="artifactOf(item, field.key)?.truncated">
              · {{ $t('submission.artifact.truncated') }}</template
            >
          </span>
          <button
            v-if="downloadable(item, field.key)"
            class="small-button"
            type="button"
            @click="download(item.artifacts![field.key]!, item, field.key)"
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
</template>

<style scoped>
.case-detail {
  padding: 4px 6px 12px;
  border-top: 1px dashed color-mix(in srgb, currentColor 15%, transparent);
}

.history-download-note {
  font-size: 12px;
  margin: 6px 0 0;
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
</style>
