<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { authApi } from '../features/auth/api'
import { useAuthStore } from '../features/auth/stores/auth'
import type { ProfileRevision, ProfileVisibility } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'
import ReasonAction from '../shared/components/ReasonAction.vue'
import type { Locale } from '../shared/i18n/types'
import { useLocale } from '../shared/i18n/useLocale'

const auth = useAuthStore()
const { t } = useI18n()
const { locale: currentLocale, setLocale } = useLocale()
const locale = ref<Locale>(currentLocale.value)
const view = ref<'profile' | 'security' | 'history'>('profile')
const revisions = ref<ProfileRevision[]>([])
const displayName = ref('')
const bio = ref('')
const signature = ref('')
const avatarUrl = ref('')
const profileVisibility = ref<ProfileVisibility>('public')
const defaultCodeOpen = ref(false)
const currentPassword = ref('')
const newEmail = ref('')
const newPassword = ref('')
const confirmNewPassword = ref('')
const captchaToken = ref(sessionStorage.getItem('oj.recaptchaToken') ?? '')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')

async function loadSettings() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    if (!auth.user) await auth.loadCurrentUser()
    if (auth.user) {
      displayName.value = auth.user.displayName
      defaultCodeOpen.value = auth.user.defaultCodeOpen
      locale.value = auth.user.preferredLocale
      setLocale(locale.value)
      try {
        const profile = await authApi.publicProfile(auth.user.id)
        bio.value = profile.bio
        signature.value = profile.signature
        avatarUrl.value = profile.avatarUrl
        profileVisibility.value = profile.profileVisibility
      } catch {
        // A private profile is still valid; the fields remain editable below.
      }
    }
    revisions.value = (await authApi.profileRevisions()).items
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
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

function automaticSaveReason() {
  return t('profileRevision.manualSave')
}

function saveProfile(reason: string) {
  if (!displayName.value.trim()) {
    errorMessage.value = '显示名称不能为空'
    return
  }
  void run(async () => {
    await authApi.updateProfile({
      displayName: displayName.value.trim(),
      bio: bio.value,
      signature: signature.value,
      avatarUrl: avatarUrl.value,
      profileVisibility: profileVisibility.value,
      reason: reason.trim() || automaticSaveReason(),
    })
    revisions.value = (await authApi.profileRevisions()).items
  }, '资料修订已创建')
}

function savePreferences() {
  void run(async () => {
    auth.user = await authApi.updatePreferences({
      preferredLocale: locale.value,
      defaultCodeOpen: defaultCodeOpen.value,
    })
    setLocale(locale.value)
  }, '偏好已更新')
}

function saveCaptchaToken() {
  sessionStorage.setItem('oj.recaptchaToken', captchaToken.value.trim())
  actionMessage.value = captchaToken.value.trim()
    ? '验证 Token 已更新'
    : '验证 Token 已清除'
}

function changeEmail() {
  if (!currentPassword.value || !newEmail.value) {
    errorMessage.value = '请输入当前密码和新邮箱'
    return
  }
  void run(async () => {
    await auth.applyAuth(
      await authApi.changeEmail({
        currentPassword: currentPassword.value,
        newEmail: newEmail.value,
      }),
    )
    currentPassword.value = ''
    newEmail.value = ''
  }, '邮箱已更新')
}

function changePassword() {
  if (newPassword.value.length < 12) {
    errorMessage.value = '新密码长度至少 12 位'
    return
  }
  if (newPassword.value !== confirmNewPassword.value) {
    errorMessage.value = '两次输入的新密码不一致'
    return
  }
  void run(async () => {
    await authApi.changePassword({
      currentPassword: currentPassword.value,
      newPassword: newPassword.value,
    })
    currentPassword.value = ''
    newPassword.value = ''
    confirmNewPassword.value = ''
  }, '密码已更新，登录会话已轮换')
}

function restoreReason(revision: ProfileRevision) {
  return t('profileRevision.restore', {
    revisionNo: revision.revisionNo,
  })
}

function restoreRevision(revision: ProfileRevision, reason: string) {
  void run(async () => {
    await authApi.restoreProfileRevision(revision.id, {
      reason: reason.trim() || restoreReason(revision),
    })
    await loadSettings()
  }, '资料修订已恢复')
}

onMounted(loadSettings)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ auth.user?.email }}
        </p>
        <h1>{{ $t('nav.settings') }}</h1>
      </div>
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
      <div class="tabs">
        <button
          :class="{ active: view === 'profile' }"
          type="button"
          @click="view = 'profile'"
        >
          资料与偏好
        </button>
        <button
          :class="{ active: view === 'security' }"
          type="button"
          @click="view = 'security'"
        >
          安全
        </button>
        <button
          :class="{ active: view === 'history' }"
          type="button"
          @click="view = 'history'"
        >
          资料历史
        </button>
      </div>

      <div
        v-if="view === 'profile'"
        class="two-column"
      >
        <form
          class="card form-grid"
          @submit.prevent="saveProfile(automaticSaveReason())"
        >
          <h2 class="span-2">
            个人资料
          </h2>
          <label>
            显示名称
            <input
              v-model="displayName"
              maxlength="128"
              required
            >
          </label>
          <label>
            可见性
            <select v-model="profileVisibility">
              <option value="public">public</option>
              <option value="registered">registered</option>
              <option value="private">private</option>
            </select>
          </label>
          <label class="span-2">
            头像 URL
            <input
              v-model="avatarUrl"
              type="url"
              maxlength="2048"
              placeholder="https://…"
            >
          </label>
          <label class="span-2">
            简介
            <textarea
              v-model="bio"
              rows="5"
              maxlength="4096"
            />
          </label>
          <label class="span-2">
            个人主页签名
            <textarea
              v-model="signature"
              rows="3"
              maxlength="512"
            />
          </label>
          <ReasonAction
            :action-label="$t('common.save')"
            :auto-reason="automaticSaveReason()"
            button-class="primary"
            :disabled="isacting"
            @run="saveProfile"
          />
        </form>

        <form
          class="card form-grid"
          @submit.prevent="savePreferences"
        >
          <h2 class="span-2">
            偏好
          </h2>
          <label>
            界面 / 账户语言
            <select
              v-model="locale"
              @change="setLocale(locale)"
            >
              <option value="zh-CN">中文</option>
              <option value="en-US">English</option>
            </select>
          </label>
          <label class="checkbox-label">
            <input
              v-model="defaultCodeOpen"
              type="checkbox"
            >
            新提交默认开源
          </label>
          <button
            class="primary"
            type="submit"
            :disabled="isacting"
          >
            {{ $t('common.save') }}
          </button>
        </form>
      </div>

      <div
        v-else-if="view === 'security'"
        class="two-column"
      >
        <form
          class="card form-grid"
          @submit.prevent="changeEmail"
        >
          <h2 class="span-2">
            更换邮箱
          </h2>
          <label>
            当前密码
            <input
              v-model="currentPassword"
              type="password"
              autocomplete="current-password"
              required
            >
          </label>
          <label>
            新邮箱
            <input
              v-model="newEmail"
              type="email"
              autocomplete="email"
              required
              maxlength="320"
            >
          </label>
          <button
            class="primary"
            type="submit"
            :disabled="isacting"
          >
            更换邮箱
          </button>
        </form>

        <form
          class="card form-grid"
          @submit.prevent="changePassword"
        >
          <h2 class="span-2">
            更换密码
          </h2>
          <label>
            当前密码
            <input
              v-model="currentPassword"
              type="password"
              autocomplete="current-password"
              required
            >
          </label>
          <label>
            新密码
            <input
              v-model="newPassword"
              type="password"
              autocomplete="new-password"
              minlength="12"
              maxlength="72"
              required
            >
          </label>
          <label>
            确认新密码
            <input
              v-model="confirmNewPassword"
              type="password"
              autocomplete="new-password"
              minlength="12"
              required
            >
          </label>
          <button
            class="danger"
            type="submit"
            :disabled="isacting"
          >
            更换密码
          </button>
        </form>
      </div>

      <div
        v-else
        class="card data-table"
      >
        <div class="data-row data-head history-grid">
          <span>修订</span>
          <span>修改者</span>
          <span>原因</span>
          <span>名称</span>
          <span>可见性</span>
          <span>更新时间</span>
          <span />
        </div>
        <div
          v-for="revision in revisions"
          :key="revision.id"
          class="data-row history-grid"
        >
          <span>#{{ revision.revisionNo }}</span>
          <span :title="revision.changedBy">
            {{
              revision.changedBy === auth.user?.id
                ? $t('common.currentUser')
                : `${revision.changedBy.slice(0, 8)}…`
            }}
          </span>
          <span class="table-note">{{ revision.reason || '—' }}</span>
          <span>{{ revision.profile.displayName }}</span>
          <span>{{ revision.profile.profileVisibility }}</span>
          <span>{{ new Date(revision.createdAt).toLocaleString() }}</span>
          <ReasonAction
            :action-label="$t('common.restore')"
            :auto-reason="restoreReason(revision)"
            button-class="small-button"
            :disabled="isacting"
            @run="(reason: string) => restoreRevision(revision, reason)"
          />
        </div>
      </div>

      <form
        class="card recaptcha-panel"
        @submit.prevent="saveCaptchaToken"
      >
        <label>
          reCAPTCHA / 人机验证 Token（按服务端策略使用）
          <input
            v-model="captchaToken"
            type="password"
            autocomplete="off"
            placeholder="留空表示清除"
          >
        </label>
        <button
          class="secondary"
          type="submit"
        >
          更新 Token
        </button>
      </form>
    </template>
  </section>
</template>
