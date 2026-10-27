<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import RecaptchaV2 from '../shared/components/RecaptchaV2.vue'

import {
  validateConfirmed,
  validateDisplayName,
  validateEmail,
  validatePassword,
} from '../shared/forms/validation'

import { useRecaptchaV2Policy } from '../shared/domain/useRecaptchaV2Policy'

const {
  required: captchaRequired,
  loading: policyLoading,
  failed: policyFailed,
  reload: reloadPolicy,
} = useRecaptchaV2Policy('/auth/register')
const captchaToken = ref('')
const captchaRef = ref<InstanceType<typeof RecaptchaV2> | null>(null)
const captchaReady = computed(
  () =>
    !policyLoading.value &&
    !policyFailed.value &&
    (!captchaRequired.value || !!captchaToken.value),
)

const { t } = useI18n()
const router = useRouter()
const auth = useAuthStore()
onMounted(() => auth.loadCapabilities())
const displayName = ref('')
const email = ref('')
const password = ref('')
const confirmPassword = ref('')
const errorMessage = useNotificationMessage('error')

async function register() {
  if (
    auth.isLoading ||
    !captchaReady.value ||
    auth.registrationEnabled !== true
  )
    return
  errorMessage.value = ''
  // UI 层数据审计：先前端核验（规则与 openapi RegisterRequest 对齐），
  // 不合法不发起请求，错误信息具体到字段。
  const issue =
    validateDisplayName(displayName.value) ??
    validateEmail(email.value) ??
    validatePassword(password.value) ??
    validateConfirmed(password.value, confirmPassword.value)
  if (issue) {
    errorMessage.value = issue
    return
  }
  try {
    await auth.register(
      {
        displayName: displayName.value.trim(),
        email: email.value,
        password: password.value,
      },
      captchaToken.value,
    )
    await router.push('/problems')
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error, t('auth.registerFailed'))
    void auth.loadCapabilities()
  } finally {
    captchaRef.value?.reset()
    captchaToken.value = ''
  }
}
</script>

<template>
  <section class="login-card">
    <div>
      <p class="eyebrow">HsOJ</p>
      <h1>{{ $t('auth.registerTitle') }}</h1>
    </div>

    <p v-if="auth.capabilitiesError" role="alert">
      {{ t('errors.requestFailed') }}
      <button type="button" @click="auth.loadCapabilities()">
        {{ t('common.retry') }}
      </button>
    </p>
    <p v-else-if="auth.registrationEnabled === false" role="status">
      {{ t('auth.registrationClosed') }}
      <RouterLink to="/login">{{ t('auth.backToLogin') }}</RouterLink>
    </p>
    <form v-if="auth.registrationEnabled === true" @submit.prevent="register">
      <label>
        {{ $t('auth.displayName') }}
        <input
          v-model="displayName"
          autocomplete="nickname"
          required
          maxlength="128"
        />
      </label>
      <label>
        {{ $t('auth.email') }}
        <input
          v-model="email"
          type="email"
          autocomplete="email"
          required
          maxlength="320"
        />
      </label>
      <label>
        {{ $t('auth.password') }}
        <input
          v-model="password"
          type="password"
          autocomplete="new-password"
          required
          minlength="12"
          maxlength="72"
        />
        <small class="muted">{{ $t('auth.passwordHint') }}</small>
      </label>
      <label>
        {{ $t('auth.confirmPassword') }}
        <input
          v-model="confirmPassword"
          type="password"
          autocomplete="new-password"
          required
          minlength="12"
        />
      </label>
      <p v-if="policyFailed" role="alert">
        {{ $t('errors.requestFailed') }}
        <button type="button" @click="reloadPolicy">
          {{ $t('common.retry') }}
        </button>
      </p>
      <RecaptchaV2
        v-if="captchaRequired && !policyLoading && !policyFailed"
        ref="captchaRef"
        @verified="(token) => (captchaToken = token)"
        @expired="captchaToken = ''"
      />
      <button
        class="primary"
        type="submit"
        :disabled="auth.isLoading || !captchaReady"
      >
        {{ auth.isLoading ? $t('common.loading') : $t('auth.register') }}
      </button>
      <RouterLink class="secondary-action" to="/login">
        {{ $t('auth.backToLogin') }}
      </RouterLink>
    </form>
  </section>
</template>
