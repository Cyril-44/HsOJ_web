<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type {
  TestCase,
  TestCaseGroup,
  TestdataRevision,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'

const route = useRoute()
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
              input: { text: '输入' },
              expectedOutput: { text: '输出' },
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
  '{\n  "type": "traditional",\n  "input": { "text": "输入" },\n  "expectedOutput": { "text": "输出" },\n  "weight": 1\n}',
)
const caseId = ref('')
const publishReason = ref('')
const deleteReason = ref('')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error('JSON 格式不正确')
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

function createRevision() {
  void run(async () => {
    const payload = parseJson<{ groups: unknown }>(revisionJson.value)
    const created = await problemApi.createTestdataRevision(slug.value, {
      groups: payload.groups as never,
    })
    await loadRevisions(created.id)
  }, '测试数据修订已创建')
}

function patchRevision() {
  if (!selectedRevision.value) return
  void run(async () => {
    const payload = parseJson<{ groups: unknown }>(revisionJson.value)
    const created = await problemApi.patchTestdataRevision(
      slug.value,
      selectedRevision.value!.id,
      {
        groups: payload.groups as never,
      },
    )
    await loadRevisions(created.id)
  }, '已基于所选修订创建新测试数据')
}

function publishRevision() {
  if (!selectedRevision.value) return
  if (!publishReason.value.trim()) {
    errorMessage.value = '请填写发布原因'
    return
  }
  void run(async () => {
    const published = await problemApi.publishTestdataRevision(
      slug.value,
      selectedRevision.value!.id,
      {
        reason: publishReason.value.trim(),
      },
    )
    await loadRevisions(published.id)
  }, '测试数据已发布')
}

function addGroup() {
  if (!selectedRevision.value) return
  void run(async () => {
    const payload = parseJson<Record<string, unknown>>(groupJson.value)
    const created = await problemApi.addTestGroup(
      slug.value,
      selectedRevision.value!.id,
      payload as never,
    )
    await loadRevisions(created.id)
  }, '测试点分组已添加')
}

function addCase() {
  if (!selectedRevision.value || !selectedGroupId.value) {
    errorMessage.value = '请选择测试点分组'
    return
  }
  void run(async () => {
    const payload = parseJson<Record<string, unknown>>(caseJson.value)
    const created = await problemApi.addTestCase(
      slug.value,
      selectedRevision.value!.id,
      selectedGroupId.value,
      payload as never,
    )
    await loadRevisions(created.id)
  }, '测试点已添加')
}

function updateCase() {
  if (!caseId.value.trim()) {
    errorMessage.value = '请输入测试点 ID'
    return
  }
  void run(async () => {
    const payload = parseJson<Record<string, unknown>>(caseJson.value)
    const created = await problemApi.updateTestCase(
      caseId.value.trim(),
      payload as never,
    )
    await loadRevisions(created.id)
  }, '测试点已更新')
}

function deleteCase() {
  if (!caseId.value.trim() || !deleteReason.value.trim()) {
    errorMessage.value = '请输入测试点 ID 和删除原因'
    return
  }
  void run(async () => {
    const created = await problemApi.deleteTestCase(caseId.value.trim(), {
      reason: deleteReason.value.trim(),
    })
    await loadRevisions(created.id)
  }, '测试点已删除')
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
      :to="`/problems/${slug}`"
    >
      ← {{ $t('problem.detail') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          Testdata
        </p>
        <h1>{{ slug }} · 测试数据</h1>
      </div>
      <button
        class="secondary"
        type="button"
        @click="inspectRevision"
      >
        读取所选修订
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
          测试数据修订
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
        <label>
          发布原因
          <input
            v-model="publishReason"
            maxlength="2048"
          >
        </label>
        <button
          class="primary"
          type="button"
          :disabled="isacting"
          @click="publishRevision"
        >
          发布
        </button>
      </div>

      <div class="card data-table">
        <div class="data-row data-head testdata-grid">
          <span>修订</span><span>关联题目修订</span><span>分组</span><span>创建时间</span><span>发布时间</span>
        </div>
        <button
          v-for="revision in revisions"
          :key="revision.id"
          class="data-row testdata-grid"
          type="button"
          @click="selectRevision(revision)"
        >
          <span>#{{ revision.revisionNo }}</span>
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
          @submit.prevent="createRevision"
        >
          <h2>创建 / 替换修订</h2>
          <label>
            TestdataCreateRequest JSON
            <textarea
              v-model="revisionJson"
              class="mono"
              rows="16"
              spellcheck="false"
            />
          </label>
          <div class="button-row">
            <button
              class="primary"
              type="submit"
              :disabled="isacting"
            >
              创建修订
            </button>
            <button
              class="secondary"
              type="button"
              :disabled="isacting"
              @click="patchRevision"
            >
              基于所选修订修改
            </button>
          </div>
        </form>

        <div class="stack-form">
          <form
            class="card json-form"
            @submit.prevent="addGroup"
          >
            <h2>添加分组</h2>
            <label>
              TestCaseGroupInput JSON
              <textarea
                v-model="groupJson"
                class="mono"
                rows="8"
                spellcheck="false"
              />
            </label>
            <button
              class="primary"
              type="submit"
              :disabled="isacting"
            >
              添加分组
            </button>
          </form>

          <form
            class="card json-form"
            @submit.prevent="addCase"
          >
            <h2>添加测试点</h2>
            <label>
              分组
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
            <label>
              TestCaseInput JSON
              <textarea
                v-model="caseJson"
                class="mono"
                rows="9"
                spellcheck="false"
              />
            </label>
            <button
              class="primary"
              type="submit"
              :disabled="isacting"
            >
              添加测试点
            </button>
          </form>
        </div>
      </div>

      <div class="two-column">
        <div class="card data-table">
          <h2>分组</h2>
          <div class="data-row data-head group-grid">
            <span>名称</span><span>顺序</span><span>权重</span><span>用例</span>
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
          <h2>测试点</h2>
          <div class="data-row data-head group-grid">
            <span>#</span><span>类型</span><span>权重</span><span>ID</span>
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
          更新 / 删除测试点
        </h2>
        <label>测试点 ID<input v-model="caseId"></label>
        <label>删除原因<input
          v-model="deleteReason"
          maxlength="2048"
        ></label>
        <label class="span-2">
          TestCaseInput JSON
          <textarea
            v-model="caseJson"
            class="mono"
            rows="8"
            spellcheck="false"
          />
        </label>
        <div class="button-row">
          <button
            class="secondary"
            type="button"
            :disabled="isacting"
            @click="updateCase"
          >
            更新
          </button>
          <button
            class="danger"
            type="button"
            :disabled="isacting"
            @click="deleteCase"
          >
            删除
          </button>
        </div>
      </form>
    </template>
  </section>
</template>
