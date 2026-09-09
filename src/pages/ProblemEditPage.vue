<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { problemApi } from '../features/problem/api'
import type {
  LocalizedContent,
  ProblemBank,
  ProblemDetail,
  ProblemType,
  ProblemUpdateRequest,
  ProblemVisibility,
} from '../features/problem/types'
import { getApiErrorMessage } from '../shared/api/http'
import type { Locale } from '../shared/i18n/types'
import { useLocale } from '../shared/i18n/useLocale'

const route = useRoute()
const router = useRouter()
const { locale } = useLocale()
const slug = computed(() =>
  route.params.slug ? String(route.params.slug) : '',
)
const isNew = computed(() => route.name === 'problem-new')
const banks = ref<ProblemBank[]>([])
const types = ref<ProblemType[]>([])
const problem = ref<ProblemDetail | null>(null)
const isLoading = ref(true)
const isSaving = ref(false)
const errorMessage = ref('')
const successMessage = ref('')

const slugValue = ref('')
const bankId = ref('')
const typeCode = ref('traditional')
const visibility = ref<ProblemVisibility>('private')
const timeLimitMs = ref(1000)
const memoryLimitKb = ref(262144)
const typeConfigJson = ref('{}')
const localeForms = ref<LocalizedContent[]>([])
const selectedLocale = ref(locale.value)
const newLocale = ref<Locale>(locale.value === 'zh-CN' ? 'en-US' : 'zh-CN')

const selectedForm = computed(
  () =>
    localeForms.value.find((item) => item.locale === selectedLocale.value) ??
    localeForms.value[0],
)

function parseTypeConfig(): Record<string, unknown> | undefined {
  if (!typeConfigJson.value.trim()) return undefined
  try {
    const parsed = JSON.parse(typeConfigJson.value) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      throw new Error('not object')
    return parsed as Record<string, unknown>
  } catch {
    throw new Error('题型配置必须是 JSON object')
  }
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
      localeForms.value = [
        {
          locale: locale.value,
          title: '',
          statement: '',
          inputSpec: '',
          outputSpec: '',
        },
      ]
    } else {
      problem.value = await problemApi.detail(slug.value)
      const revision = problem.value.currentRevision
      slugValue.value = problem.value.slug
      bankId.value = problem.value.bankId
      typeCode.value = revision.typeCode
      visibility.value = revision.visibility
      timeLimitMs.value = revision.timeLimitMs
      memoryLimitKb.value = revision.memoryLimitKb
      typeConfigJson.value = JSON.stringify(revision.typeConfig ?? {}, null, 2)
      localeForms.value = revision.locales.map((item) => ({ ...item }))
      selectedLocale.value = revision.locales[0]?.locale ?? locale.value
    }
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function save() {
  errorMessage.value = ''
  successMessage.value = ''
  if (!selectedForm.value?.title.trim()) {
    errorMessage.value = '标题不能为空'
    return
  }
  let config: Record<string, unknown> | undefined
  try {
    config = parseTypeConfig()
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : 'JSON 解析失败'
    return
  }
  isSaving.value = true
  try {
    if (isNew.value) {
      const created = await problemApi.create({
        slug: slugValue.value.trim(),
        bankId: bankId.value || undefined,
        locale: localeForms.value[0].locale,
        title: localeForms.value[0].title.trim(),
        statement: localeForms.value[0].statement || undefined,
        inputSpec: localeForms.value[0].inputSpec || undefined,
        outputSpec: localeForms.value[0].outputSpec || undefined,
        typeCode: typeCode.value,
        typeConfig: config,
        visibility: visibility.value,
        timeLimitMs: Number(timeLimitMs.value),
        memoryLimitKb: Number(memoryLimitKb.value),
      })
      await router.push(`/problems/${created.slug}`)
      return
    }
    const payload: ProblemUpdateRequest = {
      visibility: visibility.value,
      typeCode: typeCode.value,
      typeConfig: config,
      timeLimitMs: Number(timeLimitMs.value),
      memoryLimitKb: Number(memoryLimitKb.value),
      locales: localeForms.value,
    }
    problem.value = await problemApi.update(slug.value, payload)
    successMessage.value = '已创建新的题目修订；发布后对使用者生效'
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error, '保存失败')
  } finally {
    isSaving.value = false
  }
}

async function runLocaleAction(action: () => Promise<ProblemDetail>) {
  errorMessage.value = ''
  successMessage.value = ''
  try {
    problem.value = await action()
    localeForms.value = problem.value.currentRevision.locales.map((item) => ({
      ...item,
    }))
    successMessage.value = '语言内容修订已创建'
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  }
}

function replaceSelectedLocale() {
  if (!selectedForm.value?.title.trim()) {
    errorMessage.value = '标题不能为空'
    return
  }
  void runLocaleAction(() =>
    problemApi.replaceLocale(slug.value, {
      ...selectedForm.value!,
      locale: selectedForm.value!.locale,
      title: selectedForm.value!.title.trim(),
    }),
  )
}

function updateSelectedLocale() {
  if (!selectedForm.value?.title.trim()) {
    errorMessage.value = '标题不能为空'
    return
  }
  void runLocaleAction(() =>
    problemApi.updateLocale(slug.value, selectedForm.value!.locale, {
      ...selectedForm.value!,
      title: selectedForm.value!.title.trim(),
    }),
  )
}

function addLocale() {
  if (localeForms.value.some((item) => item.locale === newLocale.value)) {
    errorMessage.value = '该语言已存在'
    return
  }
  localeForms.value.push({
    locale: newLocale.value,
    title: '',
    statement: '',
    inputSpec: '',
    outputSpec: '',
  })
  selectedLocale.value = newLocale.value
}

function deleteSelectedLocale() {
  if (localeForms.value.length <= 1) {
    errorMessage.value = '至少保留一个语言'
    return
  }
  const localeToDelete = selectedForm.value?.locale
  if (!localeToDelete) return
  void runLocaleAction(async () => {
    const detail = await problemApi.deleteLocale(slug.value, localeToDelete)
    const remaining = localeForms.value.filter(
      (item) => item.locale !== localeToDelete,
    )
    selectedLocale.value = remaining[0]?.locale ?? locale.value
    return detail
  })
}

onMounted(load)
</script>

<template>
  <section class="page">
    <RouterLink
      class="back-link"
      to="/problems"
    >
      ← {{ $t('problem.list') }}
    </RouterLink>
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('personalProblem.title') }}
        </p>
        <h1>{{ isNew ? $t('personalProblem.new') : `编辑 ${slug}` }}</h1>
      </div>
      <button
        class="primary"
        type="button"
        :disabled="isSaving || isLoading"
        @click="save"
      >
        {{ isSaving ? $t('common.loading') : $t('common.save') }}
      </button>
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
        @submit.prevent="save"
      >
        <label>
          Slug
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
          题库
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
          题型
          <select v-model="typeCode">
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
          可见性
          <select v-model="visibility">
            <option value="public">public</option>
            <option value="unlisted">unlisted</option>
            <option value="private">private</option>
            <option value="archived">archived</option>
          </select>
        </label>
        <label>
          时间限制（ms）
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
          内存限制（KiB）
          <input
            v-model.number="memoryLimitKb"
            type="number"
            min="1024"
            max="8388608"
            step="1024"
            required
          >
        </label>
        <label class="span-2">
          题型配置 JSON
          <textarea
            v-model="typeConfigJson"
            class="mono"
            rows="5"
            spellcheck="false"
          />
        </label>
      </form>

      <div
        v-if="!isNew"
        class="tabs"
      >
        <button
          v-for="item in localeForms"
          :key="item.locale"
          :class="{ active: selectedLocale === item.locale }"
          type="button"
          @click="selectedLocale = item.locale"
        >
          {{ item.locale }}
        </button>
      </div>

      <form
        v-if="selectedForm"
        class="card form-grid locale-editor"
        @submit.prevent="save"
      >
        <label>
          标题
          <input
            v-model="selectedForm.title"
            maxlength="255"
            required
          >
        </label>
        <label class="span-2">
          题面（Markdown）
          <textarea
            v-model="selectedForm.statement"
            rows="12"
          />
        </label>
        <label class="span-2">
          输入说明（Markdown）
          <textarea
            v-model="selectedForm.inputSpec"
            rows="4"
          />
        </label>
        <label class="span-2">
          输出说明（Markdown）
          <textarea
            v-model="selectedForm.outputSpec"
            rows="4"
          />
        </label>
      </form>
      <div
        v-if="!isNew"
        class="card locale-actions"
      >
        <label>
          添加语言
          <select v-model="newLocale">
            <option value="zh-CN">zh-CN</option>
            <option value="en-US">en-US</option>
          </select>
        </label>
        <div class="button-row">
          <button
            class="secondary"
            type="button"
            @click="addLocale"
          >
            添加到编辑器
          </button>
          <button
            class="primary"
            type="button"
            @click="replaceSelectedLocale"
          >
            新增 / 替换语言修订
          </button>
          <button
            class="secondary"
            type="button"
            @click="updateSelectedLocale"
          >
            更新当前语言
          </button>
          <button
            class="danger"
            type="button"
            @click="deleteSelectedLocale"
          >
            删除当前语言
          </button>
        </div>
      </div>
    </template>
  </section>
</template>
