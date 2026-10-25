<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { useI18n } from 'vue-i18n'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'

import RecaptchaV2 from '../shared/components/RecaptchaV2.vue'
import { validateEmail } from '../shared/forms/validation'

import { useRecaptchaV2Policy } from '../shared/domain/useRecaptchaV2Policy'

const {
  required: captchaRequired,
  loading: policyLoading,
  failed: policyFailed,
  reload: reloadPolicy,
} = useRecaptchaV2Policy('/auth/login')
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
const route = useRoute()
const auth = useAuthStore()
const email = ref('')
const password = ref('')
const errorMessage = useNotificationMessage('error')

async function login() {
  if (auth.isLoading || !captchaReady.value) return
  errorMessage.value = ''
  // 前端核验邮箱格式；密码只查非空（规则核验属注册/改密场景）。
  const issue =
    validateEmail(email.value) ??
    (password.value ? null : t('auth.emailPasswordRequired'))
  if (issue) {
    errorMessage.value = issue
    return
  }
  try {
    await auth.login(email.value, password.value, captchaToken.value)
    const redirect = route.query.redirect
    await router.push(
      typeof redirect === 'string' && redirect.startsWith('/')
        ? redirect
        : '/problems',
    )
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error, t('auth.loginFailed'))
  } finally {
    captchaRef.value?.reset()
    captchaToken.value = ''
  }
}
</script>

<template>
  <section class="login-card">
    <div>
      <p class="eyebrow">
        HsOJ
      </p>
      <h1>{{ $t('auth.loginTitle') }}</h1>
    </div>

    <form @submit.prevent="login">
      <label>
        {{ $t('auth.email') }}
        <input
          v-model="email"
          type="email"
          autocomplete="email"
          required
        >
      </label>
      <label>
        {{ $t('auth.password') }}
        <input
          v-model="password"
          type="password"
          autocomplete="current-password"
          required
          minlength="12"
        >
      </label>
      <p
        v-if="policyFailed"
        role="alert"
      >
        {{ $t('errors.requestFailed') }}
        <button
          type="button"
          @click="reloadPolicy"
        >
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
        {{ auth.isLoading ? $t('common.loading') : $t('common.login') }}
      </button>
      <RouterLink
        class="secondary-action"
        to="/register"
      >
        {{ $t('auth.register') }}
      </RouterLink>
      <p class="muted first-user-hint">
        {{ $t('auth.firstUserHint') }}
      </p>
    </form>
  </section>
</template>

<style scoped>
.first-user-hint {
  font-size: 12px;
}
</style>
