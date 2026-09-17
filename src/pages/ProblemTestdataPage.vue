<script setup lang="ts">
import { fileApi } from '../features/file/api'
import TestdataFiles from '../features/file/TestdataFiles.vue'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../features/problem/api'
import type { ProblemDetail, TestdataRevision } from '../features/problem/types'
import {
  draftFromRevision,
  draftSignature,
  serializeDraft,
  validateDraft,
  type DraftGroup,
} from '../features/problem/testdata-draft'
import TestdataDraftEditor from '../features/problem/components/TestdataDraftEditor.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import { useAuthStore } from '../features/auth/stores/auth'

/**
 * 测试数据管理页（重写，交互参考 LibreOJ judge-settings）：
 *
 * - 修订时间线：浏览历史不可变修订，一键载入为草稿；
 * - 草稿编辑器：本地编辑整棵分组/测试点树（TestdataDraftEditor），
 *   「保存为新修订 / 基于所选修订修改」一次性提交，杜绝旧版
 *   「每加一个测试点调一次 API = 多一个不可变修订」的问题；
 * - 发布：将所选修订发布为当前生效版本。
 */
const route = useRoute()
const { t } = useI18n()
const auth = useAuthStore()
const { domainPath, can } = useDomain()
const managedProblem = ref<ProblemDetail | null>(null)
const canManageFiles = computed(() => !!auth.user && (managedProblem.value?.ownerId === auth.user.id || can('problem.manage') || managedProblem.value?.grants.some(grant => grant.subjectKind === 'user' && grant.subjectId === auth.user?.id && grant.permission === 'manage' && grant.effect === 'allow' && (!grant.expiresAt || Date.parse(grant.expiresAt) > Date.now()))))

const slug = computed(() => String(route.params.slug ?? ''))
const revisions = ref<TestdataRevision[]>([])
const selectedRevisionId = ref('')
const draftGroups = ref<DraftGroup[]>([])
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')

const selectedRevision = computed(
  () => revisions.value.find((item) => item.id === selectedRevisionId.value) ?? null,
)

/** 草稿脏检测：与所选修订的序列化形态对比。 */
const savedSignature = computed(() => {
  if (!selectedRevision.value) return ''
  const restored = draftFromRevision(selectedRevision.value)
  return draftSignature(restored)
})
const isDirty = computed(
  () =>
    draftGroups.value.length > 0 &&
    draftSignature(draftGroups.value) !== savedSignature.value,
)
const validationProblems = computed(() => validateDraft(draftGroups.value))
const testdataFileIds = computed(() => draftGroups.value.flatMap(group => group.cases.flatMap(item => [item.input?.fileId, item.expectedOutput?.fileId].filter((id): id is string => !!id))))
const canSave = computed(
  () =>
    !isacting.value &&
    draftGroups.value.length > 0 &&
    validationProblems.value.length === 0,
)

function actorLabel(actorId: string | undefined) {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return `${actorId.slice(0, 8)}…`
}

async function loadRevisions(selectId?: string) {
  revisions.value = (await problemApi.testdataRevisions(slug.value)).items
  const next =
    revisions.value.find(
      (item) => item.id === (selectId ?? selectedRevisionId.value),
    ) ??
    revisions.value.find((item) => item.publishedAt) ??
    revisions.value[0]
  if (next) applySelection(next)
}

function applySelection(revision: TestdataRevision) {
  selectedRevisionId.value = revision.id
  draftGroups.value = draftFromRevision(revision)
}

function selectRevision(revision: TestdataRevision) {
  if (
    isDirty.value &&
    revision.id !== selectedRevisionId.value &&
    !window.confirm(t('testdata.discardDraftConfirm'))
  ) {
    return
  }
  applySelection(revision)
}

async function run(action: () => Promise<void>, success: string) {
  isacting.value = true
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    await action()
    actionMessage.value = success
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

async function prepareGroups() {
  const groups = serializeDraft(draftGroups.value)
  const problemSlug = slug.value
  for (const group of groups) {
    for (const item of group.cases ?? []) {
      for (const field of ['input', 'expectedOutput'] as const) {
        const asset = item[field]
        if (asset?.text !== undefined) {
          const file = await fileApi.upload({ category: 'testdata', problemSlug, contentType: 'text/plain; charset=utf-8', content: asset.text })
          item[field] = { fileId: file.id }
        }
      }
    }
  }
  return groups
}

function saveNewRevision(reason: string) {
  if (!canSave.value) return
  void run(async () => {
    const created = await problemApi.createTestdataRevision(slug.value, {
      groups: await prepareGroups(),
      reason: reason.trim() || t('testdata.reasons.create'),
    })
    await loadRevisions(created.id)
  }, t('testdata.created'))
}

function savePatchRevision(reason: string) {
  const revision = selectedRevision.value
  if (!canSave.value || !revision) return
  void run(async () => {
    const created = await problemApi.patchTestdataRevision(
      slug.value,
      revision.id,
      {
        groups: await prepareGroups(),
        reason: reason.trim() || t('testdata.reasons.patch'),
      },
    )
    await loadRevisions(created.id)
  }, t('testdata.patched'))
}

function publishRevision(reason: string) {
  const revision = selectedRevision.value
  if (!revision || revision.publishedAt) return
  void run(async () => {
    const published = await problemApi.publishTestdataRevision(
      slug.value,
      revision.id,
      {
        reason: reason.trim() || t('testdata.reasons.publish'),
      },
    )
    await loadRevisions(published.id)
  }, t('testdata.published'))
}

async function load() {
  managedProblem.value = null
  isLoading.value = true
  errorMessage.value = ''
  try {
    const [detail] = await Promise.all([problemApi.detail(slug.value), loadRevisions()])
    managedProblem.value = detail
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

watch(slug, load)
onMounted(load)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath(`/problems/${slug}`)"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('problem.testdata') }}
        </p>
        <h1>{{ slug }} · {{ $t('testdata.title') }}</h1>
      </div>
      <ReasonAction
        v-if="selectedRevision && !selectedRevision.publishedAt"
        :action-label="$t('testdata.publish')"
        :auto-reason="t('testdata.reasons.publish')"
        button-class="primary"
        :disabled="isacting"
        @run="publishRevision"
      />
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else>
      <!-- 修订时间线 -->
      <div class="card data-table">
        <h2>{{ $t('testdata.revisionHistory') }}</h2>
        <p
          v-if="revisions.length === 0"
          class="muted"
        >
          {{ $t('testdata.noRevisions') }}
        </p>
        <div
          v-else
          class="data-row data-head testdata-revision-grid"
        >
          <span>{{ $t('problem.revision') }}</span>
          <span>{{ $t('testdata.state') }}</span>
          <span>{{ $t('testdata.summary') }}</span>
          <span>{{ $t('testdata.changedBy') }}</span>
          <span>{{ $t('problem.createdAt') }}</span>
          <span>{{ $t('common.actions') }}</span>
        </div>
        <div
          v-for="revision in revisions"
          :key="revision.id"
          class="data-row testdata-revision-grid"
          :class="{ 'testdata-revision-selected': revision.id === selectedRevisionId }"
        >
          <span class="mono">#{{ revision.revisionNo }}</span>
          <span>
            <span :class="revision.publishedAt ? 'testdata-tag--published' : 'testdata-tag--draft'">
              {{ revision.publishedAt ? $t('testdata.publishedState') : $t('testdata.draftState') }}
            </span>
          </span>
          <span>{{ $t('testdata.revisionSummary', { groups: revision.groups.length, cases: revision.groups.reduce((sum, group) => sum + group.cases.length, 0) }) }}</span>
          <span :title="revision.createdBy">{{ actorLabel(revision.createdBy) }}</span>
          <span>{{ new Date(revision.createdAt).toLocaleString() }}</span>
          <span class="testdata-revision-actions">
            <button
              class="secondary-action"
              type="button"
              @click="selectRevision(revision)"
            >
              {{ $t('testdata.loadToDraft') }}
            </button>
            <span
              v-if="revision.reason"
              class="muted table-note"
              :title="revision.reason"
            >{{ revision.reason }}</span>
          </span>
        </div>
      </div>

      <!-- 草稿编辑器 -->
      <div class="card testdata-draft-card">
        <div class="testdata-draft-head">
          <h2>{{ $t('testdata.draftTitle') }}</h2>
          <span
            class="testdata-dirty-badge"
            :class="{ 'testdata-dirty-badge--dirty': isDirty }"
          >
            {{ isDirty ? $t('testdata.draftDirty') : $t('testdata.draftClean') }}
          </span>
        </div>
        <TestdataDraftEditor v-model="draftGroups" />
        <TestdataFiles
          v-if="canManageFiles"
          :key="slug"
          :problem-slug="slug"
          :file-ids="testdataFileIds"
        />

        <div
          v-if="validationProblems.length > 0"
          class="error-message"
        >
          {{ $t('testdata.validation.title') }}
          <ul>
            <li
              v-for="problem in validationProblems"
              :key="problem"
            >
              {{ $t(problem) }}
            </li>
          </ul>
        </div>

        <div class="testdata-save-bar">
          <ReasonAction
            :action-label="$t('testdata.createRevision')"
            :auto-reason="t('testdata.reasons.create')"
            button-class="primary"
            :disabled="!canSave"
            @run="saveNewRevision"
          />
          <ReasonAction
            :action-label="$t('testdata.patchFromSelected')"
            :auto-reason="t('testdata.reasons.patch')"
            button-class="secondary"
            :disabled="!canSave || !selectedRevision"
            @run="savePatchRevision"
          />
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.testdata-revision-grid {
  display: grid;
  grid-template-columns: 64px 90px 1fr 120px 170px minmax(200px, auto);
  gap: 8px;
  align-items: center;
}

.testdata-revision-selected {
  background: color-mix(in srgb, #4c6ef5 10%, transparent);
}

.testdata-revision-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.testdata-tag--published {
  color: #2f9e6e;
  font-weight: 600;
}

.testdata-tag--draft {
  color: #b8860b;
  font-weight: 600;
}

.testdata-draft-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.testdata-draft-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.testdata-dirty-badge {
  font-size: 13px;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
}

.testdata-dirty-badge--dirty {
  color: #e5484d;
  border-color: #e5484d;
  background: color-mix(in srgb, #e5484d 8%, transparent);
}

.testdata-save-bar {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  border-top: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  padding-top: 12px;
}
</style>
