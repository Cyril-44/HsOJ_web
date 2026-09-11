<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../features/auth/stores/auth'
import { problemApi } from '../features/problem/api'
import type {
  TestCase,
  TestCaseGroup,
  TestdataRevision,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import JsonEditorField from '../shared/components/JsonEditorField.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useDomain } from '../shared/domain/useDomain'

const route = useRoute()
const { t } = useI18n()
const auth = useAuthStore()
const { domainPath } = useDomain()
const slug = computed(() => String(route.params.slug ?? ''))
const revisions = ref<TestdataRevision[]>([])
const selectedRevisionId = ref('')
const selectedRevision = ref<TestdataRevision | null>(null)
const groups = ref<TestCaseGroup[]>([])
const cases = ref<TestCase[]>([])
const revisionJson = ref(
  JSON.stringify(
    {
      groups: [
        {
          name: 'default',
          scoreWeight: 100,
          cases: [
            {
              type: 'traditional',
              input: { text: 'input' },
              expectedOutput: { text: 'output' },
              weight: 1,
            },
          ],
        },
      ],
    },
    null,
    2,
  ),
)
const groupJson = ref('{\n  "name": "default",\n  "scoreWeight": 100\n}')
const selectedGroupId = ref('')
const caseJson = ref(
  '{\n  "type": "traditional",\n  "input": { "text": "input" },\n  "expectedOutput": { "text": "output" },\n  "weight": 1\n}',
)
const caseId = ref('')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(t('testdata.invalidJson'))
  }
}

async function loadRevisions(selectId?: string) {
  revisions.value = (await problemApi.testdataRevisions(slug.value)).items
  const next =
    revisions.value.find(
      (item) => item.id === (selectId ?? selectedRevisionId.value),
    ) ?? revisions.value[0]
  if (next) await selectRevision(next)
}

async function selectRevision(revision: TestdataRevision) {
  selectedRevisionId.value = revision.id
  selectedRevision.value = revision
  const [groupResult, caseResult] = await Promise.all([
    problemApi.testGroups(slug.value, revision.id),
    problemApi.testCases(slug.value, revision.id),
  ])
  groups.value = groupResult.items
  cases.value = caseResult.items
  selectedGroupId.value = groups.value[0]?.id ?? ''
}

async function inspectRevision() {
  const found = revisions.value.find(
    (item) => item.id === selectedRevisionId.value,
  )
  if (found)
    selectedRevision.value = await problemApi.testdataRevision(
      slug.value,
      found.id,
    )
}

async function changeRevision() {
  const found = revisions.value.find(
    (item) => item.id === selectedRevisionId.value,
  )
  if (found) await selectRevision(found)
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

function createRevision(reason: string) {
  void run(async () => {
    const payload = parseJson<{ groups: unknown }>(revisionJson.value)
    const created = await problemApi.createTestdataRevision(slug.value, {
      groups: payload.groups as never,
      reason: reason.trim() || t('testdata.reasons.create'),
    })
    await loadRevisions(created.id)
  }, t('testdata.created'))
}

function patchRevision(reason: string) {
  if (!selectedRevision.value) return
  void run(async () => {
    const payload = parseJson<{ groups: unknown }>(revisionJson.value)
    const created = await problemApi.patchTestdataRevision(
      slug.value,
      selectedRevision.value!.id,
      {
        groups: payload.groups as never,
        reason: reason.trim() || t('testdata.reasons.patch'),
      },
    )
    await loadRevisions(created.id)
  }, t('testdata.patched'))
}

function automaticPublishReason() {
  return t('testdata.reasons.publish')
}

function publishRevision(reason: string) {
  if (!selectedRevision.value) return
  void run(async () => {
    const published = await problemApi.publishTestdataRevision(
      slug.value,
      selectedRevision.value!.id,
      {
        reason: reason.trim() || automaticPublishReason(),
      },
    )
    await loadRevisions(published.id)
  }, t('testdata.published'))
}

function addGroup(reason: string) {
  if (!selectedRevision.value) return
  void run(async () => {
    const payload = parseJson<Record<string, unknown>>(groupJson.value)
    const created = await problemApi.addTestGroup(
      slug.value,
      selectedRevision.value!.id,
      {
        ...payload,
        reason: reason.trim() || t('testdata.reasons.addGroup'),
      } as never,
    )
    await loadRevisions(created.id)
  }, t('testdata.groupAdded'))
}

function addCase(reason: string) {
  if (!selectedRevision.value || !selectedGroupId.value) {
    errorMessage.value = t('testdata.groupRequired')
    return
  }
  void run(async () => {
    const payload = parseJson<Record<string, unknown>>(caseJson.value)
    const created = await problemApi.addTestCase(
      slug.value,
      selectedRevision.value!.id,
      selectedGroupId.value,
      {
        ...payload,
        reason: reason.trim() || t('testdata.reasons.addCase'),
      } as never,
    )
    await loadRevisions(created.id)
  }, t('testdata.caseAdded'))
}

function updateCase(reason: string) {
  if (!caseId.value.trim()) {
    errorMessage.value = t('testdata.caseIdRequired')
    return
  }
  void run(async () => {
    const payload = parseJson<Record<string, unknown>>(caseJson.value)
    const created = await problemApi.updateTestCase(caseId.value.trim(), {
      ...payload,
      reason: reason.trim() || t('testdata.reasons.updateCase'),
    } as never)
    await loadRevisions(created.id)
  }, t('testdata.caseUpdated'))
}

function automaticDeleteReason() {
  return t('testdata.reasons.deleteCase')
}

function deleteCase(reason: string) {
  if (!caseId.value.trim()) {
    errorMessage.value = t('testdata.caseIdRequired')
    return
  }
  void run(async () => {
    const created = await problemApi.deleteTestCase(caseId.value.trim(), {
      reason: reason.trim() || automaticDeleteReason(),
    })
    await loadRevisions(created.id)
  }, t('testdata.caseDeleted'))
}

function actorLabel(actorId: string | undefined) {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return `${actorId.slice(0, 8)}…`
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    await loadRevisions()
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
      <button
        class="secondary"
        type="button"
        @click="inspectRevision"
      >
        {{ $t('testdata.readSelected') }}
      </button>
    </div>
    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionMessage"
      class="success-message card"
    >
      {{ actionMessage }}
    </p>
    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>

    <template v-else>
      <div class="filter-bar card">
        <label>
          {{ $t('testdata.revision') }}
          <select
            v-model="selectedRevisionId"
            @change="changeRevision"
          >
            <option
              v-for="revision in revisions"
              :key="revision.id"
              :value="revision.id"
            >
              #{{ revision.revisionNo }} ·
              {{ revision.publishedAt ? 'published' : 'draft' }}
            </option>
          </select>
        </label>
        <ReasonAction
          :action-label="$t('testdata.publish')"
          :auto-reason="automaticPublishReason()"
          button-class="primary"
          :disabled="isacting"
          @run="publishRevision"
        />
      </div>

      <div class="card data-table">
        <div class="data-row data-head testdata-grid">
          <span>{{ $t('problem.revision') }}</span>
          <span>{{ $t('testdata.changedBy') }}</span>
          <span>{{ $t('problemEditor.reason') }}</span>
          <span>{{ $t('testdata.linkedProblemRevision') }}</span>
          <span>{{ $t('testdata.groupCount') }}</span>
          <span>{{ $t('problem.createdAt') }}</span>
          <span>{{ $t('problem.publishedAt') }}</span>
        </div>
        <button
          v-for="revision in revisions"
          :key="revision.id"
          class="data-row testdata-grid"
          type="button"
          @click="selectRevision(revision)"
        >
          <span>#{{ revision.revisionNo }}</span>
          <span :title="revision.createdBy">
            {{ actorLabel(revision.createdBy) }}
          </span>
          <span class="table-note">{{ revision.reason || '—' }}</span>
          <span class="mono">{{ revision.problemRevisionId }}</span>
          <span>{{ revision.groups.length }}</span>
          <span>{{ new Date(revision.createdAt).toLocaleString() }}</span>
          <span>{{
            revision.publishedAt
              ? new Date(revision.publishedAt).toLocaleString()
              : '—'
          }}</span>
        </button>
      </div>

      <div class="two-column">
        <form
          class="card json-form"
          @submit.prevent="createRevision(t('testdata.reasons.create'))"
        >
          <h2>{{ $t('testdata.createOrReplace') }}</h2>
          <div class="editor-field">
            <div class="field-label">
              TestdataCreateRequest JSON
            </div>
            <JsonEditorField
              v-model="revisionJson"
              height="420px"
            />
          </div>
          <div class="button-row">
            <ReasonAction
              :action-label="$t('testdata.createRevision')"
              :auto-reason="t('testdata.reasons.create')"
              button-class="primary"
              :disabled="isacting"
              @run="createRevision"
            />
            <ReasonAction
              :action-label="$t('testdata.patchFromSelected')"
              :auto-reason="t('testdata.reasons.patch')"
              button-class="secondary"
              :disabled="isacting"
              @run="patchRevision"
            />
          </div>
        </form>

        <div class="stack-form">
          <form
            class="card json-form"
            @submit.prevent="addGroup(t('testdata.reasons.addGroup'))"
          >
            <h2>{{ $t('testdata.addGroup') }}</h2>
            <div class="editor-field">
              <div class="field-label">
                TestCaseGroupInput JSON
              </div>
              <JsonEditorField
                v-model="groupJson"
                height="280px"
              />
            </div>
            <ReasonAction
              :action-label="$t('testdata.addGroup')"
              :auto-reason="t('testdata.reasons.addGroup')"
              button-class="primary"
              :disabled="isacting"
              @run="addGroup"
            />
          </form>

          <form
            class="card json-form"
            @submit.prevent="addCase(t('testdata.reasons.addCase'))"
          >
            <h2>{{ $t('testdata.addCase') }}</h2>
            <label>
              {{ $t('testdata.groups') }}
              <select v-model="selectedGroupId">
                <option
                  v-for="group in groups"
                  :key="group.id"
                  :value="group.id"
                >
                  {{ group.name }}
                </option>
              </select>
            </label>
            <div class="editor-field">
              <div class="field-label">
                TestCaseInput JSON
              </div>
              <JsonEditorField
                v-model="caseJson"
                height="300px"
              />
            </div>
            <ReasonAction
              :action-label="$t('testdata.addCase')"
              :auto-reason="t('testdata.reasons.addCase')"
              button-class="primary"
              :disabled="isacting"
              @run="addCase"
            />
          </form>
        </div>
      </div>

      <div class="two-column">
        <div class="card data-table">
          <h2>{{ $t('testdata.groups') }}</h2>
          <div class="data-row data-head group-grid">
            <span>{{ $t('testdata.name') }}</span>
            <span>{{ $t('testdata.ordinal') }}</span>
            <span>{{ $t('testdata.weight') }}</span>
            <span>{{ $t('testdata.caseCount') }}</span>
          </div>
          <div
            v-for="group in groups"
            :key="group.id"
            class="data-row group-grid"
          >
            <span>{{ group.name }}</span><span>{{ group.ordinal ?? '—' }}</span>
            <span>{{ group.scoreWeight ?? '—' }}</span><span>{{ group.cases.length }}</span>
          </div>
        </div>

        <div class="card data-table">
          <h2>{{ $t('testdata.cases') }}</h2>
          <div class="data-row data-head group-grid">
            <span>#</span>
            <span>{{ $t('testdata.type') }}</span>
            <span>{{ $t('testdata.weight') }}</span>
            <span>{{ $t('testdata.id') }}</span>
          </div>
          <div
            v-for="item in cases"
            :key="item.id"
            class="data-row group-grid"
          >
            <span>{{ item.ordinal }}</span><span>{{ item.type }}</span><span>{{ item.weight }}</span>
            <span class="mono">{{ item.id }}</span>
          </div>
        </div>
      </div>

      <form
        class="card form-grid"
        @submit.prevent
      >
        <h2 class="span-2">
          {{ $t('testdata.updateDeleteCase') }}
        </h2>
        <label>
          {{ $t('testdata.caseId') }}
          <input v-model="caseId">
        </label>
        <div class="span-2 editor-field">
          <div class="field-label">
            TestCaseInput JSON
          </div>
          <JsonEditorField
            v-model="caseJson"
            height="300px"
          />
        </div>
        <div class="button-row">
          <ReasonAction
            :action-label="$t('testdata.update')"
            :auto-reason="t('testdata.reasons.updateCase')"
            button-class="secondary"
            :disabled="isacting"
            @run="updateCase"
          />
          <ReasonAction
            :action-label="$t('testdata.delete')"
            :auto-reason="automaticDeleteReason()"
            button-class="danger"
            :disabled="isacting"
            @run="deleteCase"
          />
        </div>
      </form>
    </template>
  </section>
</template>
