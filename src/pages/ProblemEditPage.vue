<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { MdEditor } from 'md-editor-v3'
import DOMPurify from 'dompurify'
import 'md-editor-v3/lib/style.css'
import { problemApi } from '../features/problem/api'
import type {
  LocalizedContent,
  ProblemBank,
  ProblemDetail,
  ProblemRevision,
  ProblemType,
  ProblemUpdateRequest,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import JsonEditorField from '../shared/components/JsonEditorField.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import { useAuthStore } from '../features/auth/stores/auth'
import type { Locale } from '../shared/i18n/types'
import { useLocale } from '../shared/i18n/useLocale'
import { useTheme } from '../shared/theme/useTheme'
import { useDomain } from '../shared/domain/useDomain'
import { visibilityConceptFor } from '../shared/domain/object-visibility'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { locale } = useLocale()
const { isDark } = useTheme()
const auth = useAuthStore()
const { domainPath, apiDomainId, kind } = useDomain()
/** 公开性由归属域推导，创建表单不再提供可见性选择。 */
const visibilityConcept = computed(() => visibilityConceptFor(kind.value))

const slug = computed(() =>
  route.params.slug ? String(route.params.slug) : '',
)
const isNew = computed(() => route.path.endsWith('/new'))
const backTarget = computed(() =>
  isNew.value ? domainPath('/problems') : domainPath(`/problems/${slug.value}`),
)

const banks = ref<ProblemBank[]>([])
const types = ref<ProblemType[]>([])
const problem = ref<ProblemDetail | null>(null)
const slugValue = ref('')
const bankId = ref('')
const typeCode = ref('traditional')
const timeLimitMs = ref(1000)
const memoryLimitKb = ref(262144)
const typeConfigJson = ref(typeConfigSample('traditional'))
const isTypeConfigEditorVisible = ref(false)
const isResetTypeConfigConfirmVisible = ref(false)
const localeForms = ref<LocalizedContent[]>([])
const selectedLocale = ref<Locale>(locale.value)

const isLoading = ref(true)
const isSaving = ref(false)
const restoringRevisionId = ref('')
const errorMessage = ref('')
const successMessage = ref('')

const editorTheme = computed(() => (isDark.value ? 'dark' : 'light'))
const supportedLocales: Locale[] = ['zh-CN', 'en-US']
const normalizedLocales = computed(() =>
  localeForms.value.map((item) => ({
    locale: canonicalLocale(item.locale),
    title: item.title.trim(),
    statement: item.statement ?? '',
    inputSpec: item.inputSpec ?? '',
    outputSpec: item.outputSpec ?? '',
  })),
)
const selectedForm = computed(
  () =>
    localeForms.value.find((item) => item.locale === selectedLocale.value) ??
    localeForms.value[0],
)
const typeConfigSampleText = computed(() => typeConfigSample(typeCode.value))
const typeConfigDocs = computed(() => {
  const docs = [
    {
      name: t('problemEditor.typeConfigPanel.rootName'),
      range: t('problemEditor.typeConfigPanel.rootRange'),
      description: t('problemEditor.typeConfigPanel.rootDescription'),
    },
  ]

  if (typeCode.value === 'interactive') {
    docs.push(
      {
        name: t('problemEditor.typeConfigPanel.interactorName'),
        range: t('problemEditor.typeConfigPanel.interactorRange'),
        description: t('problemEditor.typeConfigPanel.interactorDescription'),
      },
      {
        name: t('problemEditor.typeConfigPanel.entrypointName'),
        range: t('problemEditor.typeConfigPanel.entrypointRange'),
        description: t('problemEditor.typeConfigPanel.entrypointDescription'),
      },
    )
  }
  if (typeCode.value === 'communication') {
    docs.push({
      name: t('problemEditor.typeConfigPanel.participantsName'),
      range: t('problemEditor.typeConfigPanel.participantsRange'),
      description: t('problemEditor.typeConfigPanel.participantsDescription'),
    })
  }
  return docs
})

function typeConfigSample(code: string) {
  const sample: Record<string, unknown> =
    code === 'interactive'
      ? { interactor: { entrypoint: 'interactor' } }
      : code === 'communication'
        ? { participants: 2 }
        : {}
  return JSON.stringify(sample, null, 2)
}

function resetTypeConfigForSelectedType() {
  typeConfigJson.value = typeConfigSample(typeCode.value)
}

function showTypeConfigEditor() {
  if (!typeConfigJson.value.trim())
    typeConfigJson.value = typeConfigSample(typeCode.value)
}

function confirmResetTypeConfig() {
  resetTypeConfigForSelectedType()
  isResetTypeConfigConfirmVisible.value = false
}

function sanitizeMarkdownPreview(html: string) {
  return DOMPurify.sanitize(html)
}

function parseTypeConfig(): Record<string, unknown> {
  if (!typeConfigJson.value.trim()) return {}
  try {
    const parsed = JSON.parse(typeConfigJson.value) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      throw new Error('invalid object')
    return parsed as Record<string, unknown>
  } catch {
    throw new Error(t('problemEditor.errors.typeConfig'))
  }
}

function sameJson(left: unknown, right: unknown) {
  return JSON.stringify(left) === JSON.stringify(right)
}

function normalizeLocales(locales: LocalizedContent[]) {
  return locales.map((item) => ({
    locale: canonicalLocale(item.locale),
    title: item.title.trim(),
    statement: item.statement ?? '',
    inputSpec: item.inputSpec ?? '',
    outputSpec: item.outputSpec ?? '',
  }))
}

function withDefaultLocales(locales: LocalizedContent[]) {
  return supportedLocales.map((supportedLocale) => {
    const existing = locales.find(
      (item) => canonicalLocale(item.locale) === supportedLocale,
    )
    return {
      locale: supportedLocale,
      title: existing?.title ?? '',
      statement: existing?.statement ?? '',
      inputSpec: existing?.inputSpec ?? '',
      outputSpec: existing?.outputSpec ?? '',
    }
  })
}

function canonicalLocale(value: string): Locale {
  return value.toLowerCase() === 'en-us' ? 'en-US' : 'zh-CN'
}

function validateLocaleForms() {
  const invalidLocale = localeForms.value.find((item) => !item.title.trim())
  if (invalidLocale)
    throw new Error(
      t('problemEditor.errors.titleRequired', {
        locale: invalidLocale.locale,
      }),
    )
}

function applyProblem(detail: ProblemDetail) {
  problem.value = detail
  const revision = detail.currentRevision
  slugValue.value = detail.slug
  bankId.value = detail.bankId
  typeCode.value = revision.typeCode
  timeLimitMs.value = revision.timeLimitMs
  memoryLimitKb.value = revision.memoryLimitKb
  const currentTypeConfig = revision.typeConfig ?? {}
  typeConfigJson.value = JSON.stringify(
    Object.keys(currentTypeConfig).length > 0
      ? currentTypeConfig
      : JSON.parse(typeConfigSample(revision.typeCode)),
    null,
    2,
  )
  localeForms.value = withDefaultLocales(revision.locales)
  selectedLocale.value = localeForms.value.some(
    (item) => item.locale === locale.value,
  )
    ? locale.value
    : (localeForms.value[0]?.locale ?? locale.value)
}

async function loadReferenceData() {
  const [bankResult, typeResult] = await Promise.all([
    problemApi.banks(),
    problemApi.types(),
  ])
  banks.value = bankResult.items.filter((item) => item.isEnabled)
  types.value = typeResult.items.filter((item) => item.isEnabled)
}

async function load() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    await loadReferenceData()
    if (isNew.value) {
      slugValue.value = ''
      bankId.value =
        banks.value.find((item) => item.isPrimary)?.id ??
        banks.value[0]?.id ??
        ''
      typeCode.value = types.value[0]?.code ?? 'traditional'
      localeForms.value = withDefaultLocales([])
    } else {
      applyProblem(await problemApi.detail(slug.value))
    }
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.loadFailed'),
    )
  } finally {
    isLoading.value = false
  }
}

function buildUpdatePayload(reason: string): ProblemUpdateRequest | null {
  const revision = problem.value?.currentRevision
  if (!revision) throw new Error(t('problemEditor.errors.notLoaded'))

  validateLocaleForms()
  const config = parseTypeConfig()
  const nextLocales = normalizedLocales.value
  const payload: ProblemUpdateRequest = {}

  // 可见性不在此修改：由归属域推导（object-visibility.ts），跨域公开走管理员 expose。
  if (typeCode.value !== revision.typeCode) payload.typeCode = typeCode.value
  if (!sameJson(config, revision.typeConfig ?? {})) payload.typeConfig = config
  if (Number(timeLimitMs.value) !== revision.timeLimitMs)
    payload.timeLimitMs = Number(timeLimitMs.value)
  if (Number(memoryLimitKb.value) !== revision.memoryLimitKb)
    payload.memoryLimitKb = Number(memoryLimitKb.value)
  if (
    !sameJson(
      nextLocales,
      normalizeLocales(withDefaultLocales(revision.locales)),
    )
  )
    payload.locales = nextLocales

  const hasChanges = Object.keys(payload).length > 0
  if (hasChanges && reason.trim()) payload.reason = reason.trim()
  return hasChanges ? payload : null
}

async function ensureCurrentRevisionIsPublished(detail: ProblemDetail) {
  const revision = detail.currentRevision
  const alreadyCurrentAndActive =
    revision.state === 'active' &&
    Boolean(revision.publishedAt) &&
    detail.currentRevisionId === revision.id

  if (alreadyCurrentAndActive) return detail

  return problemApi.publish(slug.value || detail.slug, {
    revisionId: detail.currentRevisionId || revision.id,
    reason: t('problemEditor.reasons.autoActivate'),
  })
}

function automaticSaveReason() {
  return t('problemEditor.reasons.manualSave')
}

async function save(reason: string) {
  errorMessage.value = ''
  successMessage.value = ''
  try {
    validateLocaleForms()
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : t('problemEditor.errors.validation')
    return
  }

  isSaving.value = true
  try {
    if (isNew.value) {
      const primary = localeForms.value[0]
      const config = parseTypeConfig()
      const created = await problemApi.create({
        slug: slugValue.value.trim(),
        bankId: bankId.value || undefined,
        // 归属域随创建上下文：主题库→根域（省略走后端默认），团队页→团队域，
        // 个人页→个人域。body 字段为严格 UUID，根域哨兵 `0` 不能直接发送。
        domainId: apiDomainId.value,
        // 公开性由归属域推导（全域=public、团队=域内 private、个人=private），
        // 创建者不可选择；跨域公开只能由管理员映像（expose）。
        visibility: visibilityConcept.value.problemVisibility,
        locale: primary.locale,
        title: primary.title.trim(),
        statement: primary.statement || undefined,
        inputSpec: primary.inputSpec || undefined,
        outputSpec: primary.outputSpec || undefined,
        typeCode: typeCode.value,
        typeConfig: Object.keys(config).length > 0 ? config : undefined,
        timeLimitMs: Number(timeLimitMs.value),
        memoryLimitKb: Number(memoryLimitKb.value),
        reason: reason.trim() || automaticSaveReason(),
      })
      const updated = await problemApi.update(created.slug, {
        locales: normalizedLocales.value,
        reason: reason.trim() || t('problemEditor.reasons.autoSave'),
      })
      applyProblem(await ensureCurrentRevisionIsPublished(updated))
      await router.push(domainPath(`/problems/${created.slug}/edit`))
      return
    }

    const payload = buildUpdatePayload(reason)
    if (!payload) {
      successMessage.value = t('problemEditor.noChanges')
      return
    }
    const updated = await problemApi.update(slug.value, payload)
    applyProblem(await ensureCurrentRevisionIsPublished(updated))
    successMessage.value = t('problemEditor.saved')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.saveFailed'),
    )
  } finally {
    isSaving.value = false
  }
}

function restoreReason(revision: ProblemRevision) {
  return t('problemEditor.reasons.restore', {
    revisionNo: revision.revisionNo,
  })
}

async function restoreRevision(revision: ProblemRevision, reason: string) {
  restoringRevisionId.value = revision.id
  errorMessage.value = ''
  successMessage.value = ''
  try {
    applyProblem(
      await problemApi.restoreRevision(slug.value, revision.id, {
        reason: reason.trim() || restoreReason(revision),
      }),
    )
    successMessage.value = t('problemEditor.revisionRestored')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(
      error,
      t('problemEditor.errors.restoreFailed'),
    )
  } finally {
    restoringRevisionId.value = ''
  }
}

function actorLabel(actorId: string | undefined) {
  if (!actorId) return '—'
  if (actorId === auth.user?.id) return t('common.currentUser')
  return `${actorId.slice(0, 8)}…`
}

function formatDateTime(value: string | null) {
  return value
    ? new Intl.DateTimeFormat(locale.value, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    : '—'
}

onMounted(load)
</script>

<template>
  <section class="page problem-editor-page">
    <RouterLink
      class="back-link"
      :to="backTarget"
    >
      ← {{ isNew ? $t('problem.list') : $t('problem.detail') }}
    </RouterLink>

    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('personalProblem.title') }}
        </p>
        <h1>
          {{ isNew ? $t('personalProblem.new') : $t('personalProblem.edit') }}
        </h1>
      </div>
      <ReasonAction
        :action-label="isSaving ? $t('common.loading') : $t('common.save')"
        :auto-reason="automaticSaveReason()"
        button-class="primary"
        :disabled="isLoading || isSaving"
        @run="save"
      />
    </div>

    <div
      v-if="isLoading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else>
      <p
        v-if="errorMessage"
        class="error-message card"
      >
        {{ errorMessage }}
      </p>
      <p
        v-if="successMessage"
        class="success-message card"
      >
        {{ successMessage }}
      </p>

      <form
        class="card form-grid"
        @submit.prevent="save(automaticSaveReason())"
      >
        <!-- 归属说明：可见性由创建上下文的域决定，不可选择 -->
        <p class="span-2 domain-ownership-notice">
          {{ $t(visibilityConcept.noticeKey) }}
          <span class="mono">
            ({{ visibilityConcept.problemVisibility }})
          </span>
        </p>
        <div class="span-2 problem-config-grid">
          <div class="form-grid problem-config-fields">
            <label>
              {{ $t('problemEditor.fields.slug') }}
              <input
                v-model="slugValue"
                :disabled="!isNew"
                required
                pattern="[a-z0-9][a-z0-9_-]+"
                minlength="2"
                maxlength="128"
              >
            </label>
            <label>
              {{ $t('problemEditor.fields.bank') }}
              <select
                v-model="bankId"
                :disabled="!isNew"
              >
                <option
                  v-for="bank in banks"
                  :key="bank.id"
                  :value="bank.id"
                >
                  {{ bank.displayName }}
                </option>
              </select>
            </label>
            <label>
              {{ $t('problemEditor.fields.type') }}
              <select
                v-model="typeCode"
                @change="resetTypeConfigForSelectedType"
              >
                <option
                  v-for="type in types"
                  :key="type.code"
                  :value="type.code"
                >
                  {{ type.displayName }}
                </option>
              </select>
            </label>
            <label>
              {{ $t('problemEditor.fields.timeLimit') }}
              <input
                v-model.number="timeLimitMs"
                type="number"
                min="100"
                max="60000"
                step="100"
                required
              >
            </label>
            <label>
              {{ $t('problemEditor.fields.memoryLimit') }}
              <input
                v-model.number="memoryLimitKb"
                type="number"
                min="1024"
                max="8388608"
                step="1024"
                required
              >
            </label>
          </div>
          <label class="checkbox-label show-json-toggle">
            <input
              v-model="isTypeConfigEditorVisible"
              type="checkbox"
              @change="showTypeConfigEditor"
            >
            {{ $t('problemEditor.typeConfigPanel.showJson') }}
          </label>
        </div>
        <div
          v-if="isTypeConfigEditorVisible"
          class="span-2 type-config-panel"
        >
          <div class="type-config-panel__header">
            <div class="field-label">
              {{ $t('problemEditor.fields.typeConfig') }}
            </div>
            <button
              class="secondary"
              type="button"
              @click="isResetTypeConfigConfirmVisible = true"
            >
              {{ $t('problemEditor.typeConfigPanel.setDefault') }}
            </button>
          </div>

          <p class="type-config-warning">
            {{ $t('problemEditor.typeConfigPanel.jsonNoComments') }}
          </p>

          <JsonEditorField
            v-if="isTypeConfigEditorVisible"
            v-model="typeConfigJson"
            height="500px"
          />

          <div class="type-config-notes">
            <span class="field-label">
              {{ $t('problemEditor.typeConfigPanel.notesTitle') }}
            </span>
            <ul v-if="typeConfigDocs.length > 1">
              <li
                v-for="item in typeConfigDocs"
                :key="item.name"
              >
                <code>{{ item.name }}</code>
                <strong>{{ item.range }}</strong>
                <span>{{ item.description }}</span>
              </li>
            </ul>
            <p v-else>
              {{ $t('problemEditor.typeConfigPanel.noFields') }}
            </p>
          </div>
        </div>
      </form>

      <div
        v-if="isResetTypeConfigConfirmVisible"
        class="modal-backdrop"
      >
        <div
          class="card modal-card"
          role="dialog"
          aria-modal="true"
          :aria-label="$t('problemEditor.typeConfigPanel.setDefaultTitle')"
        >
          <h2>{{ $t('problemEditor.typeConfigPanel.setDefaultTitle') }}</h2>
          <p>{{ $t('problemEditor.typeConfigPanel.setDefaultDescription') }}</p>
          <pre class="mono type-config-confirm-sample">{{
            typeConfigSampleText
          }}</pre>
          <div class="button-row">
            <button
              class="secondary"
              type="button"
              @click="isResetTypeConfigConfirmVisible = false"
            >
              {{ $t('common.cancel') }}
            </button>
            <button
              class="primary"
              type="button"
              @click="confirmResetTypeConfig"
            >
              {{ $t('problemEditor.typeConfigPanel.setDefault') }}
            </button>
          </div>
        </div>
      </div>

      <div class="tabs language-tabs">
        <button
          v-for="form in localeForms"
          :key="form.locale"
          :class="{ active: selectedLocale === form.locale }"
          type="button"
          @click="selectedLocale = form.locale"
        >
          {{ form.locale }}
        </button>
      </div>

      <section
        v-if="selectedForm"
        class="card locale-editor"
      >
        <div class="section-heading">
          <h2>{{ selectedForm.locale }}</h2>
          <span class="muted">
            {{ $t('problemEditor.currentRevision') }}: #{{
              problem?.currentRevision.revisionNo ?? '—'
            }}
          </span>
        </div>

        <label>
          {{ $t('problemEditor.fields.title') }}
          <input
            v-model="selectedForm.title"
            maxlength="255"
            required
          >
        </label>

        <div class="editor-field">
          <div class="field-label">
            {{ $t('problemEditor.fields.statement') }}
          </div>
          <MdEditor
            :id="`statement-${selectedForm.locale}`"
            v-model="selectedForm.statement"
            :theme="editorTheme"
            :language="locale"
            :sanitize="sanitizeMarkdownPreview"
            :no-prettier="true"
            :no-upload-img="true"
            :no-mermaid="true"
            :placeholder="$t('problemEditor.markdownPlaceholder')"
            style="height: 360px; width: 100%"
          />
        </div>

        <div class="editor-field">
          <div class="field-label">
            {{ $t('problemEditor.fields.inputSpec') }}
          </div>
          <MdEditor
            :id="`input-${selectedForm.locale}`"
            v-model="selectedForm.inputSpec"
            :theme="editorTheme"
            :language="locale"
            :sanitize="sanitizeMarkdownPreview"
            :no-prettier="true"
            :no-upload-img="true"
            :no-mermaid="true"
            :placeholder="$t('problemEditor.markdownPlaceholder')"
            style="height: 220px; width: 100%"
          />
        </div>

        <div class="editor-field">
          <div class="field-label">
            {{ $t('problemEditor.fields.outputSpec') }}
          </div>
          <MdEditor
            :id="`output-${selectedForm.locale}`"
            v-model="selectedForm.outputSpec"
            :theme="editorTheme"
            :language="locale"
            :sanitize="sanitizeMarkdownPreview"
            :no-prettier="true"
            :no-upload-img="true"
            :no-mermaid="true"
            :placeholder="$t('problemEditor.markdownPlaceholder')"
            style="height: 220px; width: 100%"
          />
        </div>
      </section>

      <section
        v-if="problem"
        class="card data-table revision-history"
      >
        <h2>{{ $t('problemEditor.revisionHistory') }}</h2>
        <div class="data-row data-head revision-grid">
          <span>{{ $t('problemEditor.revision') }}</span>
          <span>{{ $t('problemEditor.state') }}</span>
          <span>{{ $t('problemEditor.visibility') }}</span>
          <span>{{ $t('problemEditor.changedBy') }}</span>
          <span>{{ $t('problemEditor.reason') }}</span>
          <span>{{ $t('problemEditor.createdAt') }}</span>
          <span>{{ $t('problemEditor.publishedAt') }}</span>
          <span>{{ $t('common.actions') }}</span>
        </div>
        <div
          v-for="revision in problem.revisions"
          :key="revision.id"
          class="data-row revision-grid"
        >
          <span>#{{ revision.revisionNo }}</span>
          <span>{{ revision.state }}</span>
          <span>{{ revision.visibility }}</span>
          <span :title="revision.createdBy">
            {{ actorLabel(revision.createdBy) }}
          </span>
          <span class="table-note">
            {{ revision.reason || '—' }}
          </span>
          <span>{{ formatDateTime(revision.createdAt) }}</span>
          <span>{{ formatDateTime(revision.publishedAt) }}</span>
          <span class="table-actions">
            <ReasonAction
              :action-label="$t('common.restore')"
              :auto-reason="restoreReason(revision)"
              button-class="small-button"
              :disabled="
                restoringRevisionId === revision.id ||
                  revision.id === problem.currentRevisionId
              "
              @run="(reason: string) => restoreRevision(revision, reason)"
            />
          </span>
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.domain-ownership-notice {
  font-size: 13px;
  padding: 10px 14px;
  border-radius: 8px;
  background: color-mix(in srgb, #4c6ef5 8%, transparent);
  border: 1px dashed color-mix(in srgb, #4c6ef5 35%, transparent);
}
</style>
