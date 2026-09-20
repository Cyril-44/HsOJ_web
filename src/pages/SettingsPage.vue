<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { authApi } from '../features/auth/api'
import { useAuthStore } from '../features/auth/stores/auth'
import type { ProfileRevision, ProfileVisibility } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'
import {
  validateConfirmed,
  validateEmail,
  validatePassword,
} from '../shared/forms/validation'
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
const emailCurrentPassword = ref('')
const passwordCurrentPassword = ref('')
const newEmail = ref('')
const newPassword = ref('')
const confirmNewPassword = ref('')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')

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
    errorMessage.value = t('settings.messages.displayNameRequired')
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
  }, t('settings.messages.profileSaved'))
}

function savePreferences() {
  void run(async () => {
    auth.user = await authApi.updatePreferences({
      preferredLocale: locale.value,
      defaultCodeOpen: defaultCodeOpen.value,
    })
    setLocale(locale.value)
  }, t('settings.messages.prefsSaved'))
}

function changeEmail() {
  // 前端核验：邮箱格式/长度先查，再补当前密码必填。
  const issue =
    validateEmail(newEmail.value) ??
    (emailCurrentPassword.value
      ? null
      : t('settings.messages.emailRequired'))
  if (issue) {
    errorMessage.value = issue
    return
  }
  void run(async () => {
    await auth.applyAuth(
      await authApi.changeEmail({
        currentPassword: emailCurrentPassword.value,
        newEmail: newEmail.value,
      }),
    )
    emailCurrentPassword.value = ''
    newEmail.value = ''
  }, t('settings.messages.emailSaved'))
}

function changePassword() {
  const issue =
    validatePassword(newPassword.value) ??
    validateConfirmed(newPassword.value, confirmNewPassword.value) ??
    (passwordCurrentPassword.value
      ? null
      : t('settings.messages.passwordRequired'))
  if (issue) {
    errorMessage.value = issue
    return
  }
  void run(async () => {
    await authApi.changePassword({
      currentPassword: passwordCurrentPassword.value,
      newPassword: newPassword.value,
    })
    passwordCurrentPassword.value = ''
    newPassword.value = ''
    confirmNewPassword.value = ''
  }, t('settings.messages.passwordSaved'))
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
  }, t('settings.messages.revisionRestored'))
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
          {{ $t('settings.tabs.profile') }}
        </button>
        <button
          :class="{ active: view === 'security' }"
          type="button"
          @click="view = 'security'"
        >
          {{ $t('settings.tabs.security') }}
        </button>
        <button
          :class="{ active: view === 'history' }"
          type="button"
          @click="view = 'history'"
        >
          {{ $t('settings.tabs.history') }}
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
            {{ $t('settings.profileTitle') }}
          </h2>
          <label>
            {{ $t('settings.displayName') }}
            <input
              v-model="displayName"
              maxlength="128"
              required
            >
          </label>
          <label>
            {{ $t('settings.visibility') }}
            <select v-model="profileVisibility">
              <option value="public">public</option>
              <option value="registered">registered</option>
              <option value="private">private</option>
            </select>
          </label>
          <label class="span-2">
            {{ $t('settings.avatarUrl') }}
            <input
              v-model="avatarUrl"
              type="url"
              maxlength="2048"
              placeholder="https://…"
            >
          </label>
          <label class="span-2">
            {{ $t('settings.bio') }}
            <textarea
              v-model="bio"
              rows="5"
              maxlength="4096"
            />
          </label>
          <label class="span-2">
            {{ $t('settings.signature') }}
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
            {{ $t('settings.prefTitle') }}
          </h2>
          <label>
            {{ $t('settings.language') }}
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
            {{ $t('settings.defaultCodeOpen') }}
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
        class="security-grid"
      >
        <form
          class="card security-card"
          @submit.prevent="changeEmail"
        >
          <div class="security-card__heading">
            <h2>{{ $t('settings.emailTitle') }}</h2>
            <p class="muted">
              {{ $t('settings.emailHint') }}
            </p>
          </div>
          <label>
            {{ $t('settings.currentPassword') }}
            <input
              v-model="emailCurrentPassword"
              type="password"
              autocomplete="current-password"
              required
            >
          </label>
          <label>
            {{ $t('settings.newEmail') }}
            <input
              v-model="newEmail"
              type="email"
              autocomplete="email"
              required
              maxlength="320"
            >
          </label>
          <button
            class="primary security-submit"
            type="submit"
            :disabled="isacting"
          >
            {{ $t('settings.updateEmail') }}
          </button>
        </form>

        <form
          class="card security-card"
          @submit.prevent="changePassword"
        >
          <div class="security-card__heading">
            <h2>{{ $t('settings.passwordTitle') }}</h2>
            <p class="muted">
              {{ $t('settings.passwordHint') }}
            </p>
          </div>
          <label>
            {{ $t('settings.currentPassword') }}
            <input
              v-model="passwordCurrentPassword"
              type="password"
              autocomplete="current-password"
              required
            >
          </label>
          <label>
            {{ $t('settings.newPassword') }}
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
            {{ $t('settings.confirmNewPassword') }}
            <input
              v-model="confirmNewPassword"
              type="password"
              autocomplete="new-password"
              minlength="12"
              maxlength="72"
              required
            >
          </label>
          <button
            class="primary security-submit"
            type="submit"
            :disabled="isacting"
          >
            {{ $t('settings.updatePassword') }}
          </button>
        </form>
      </div>

      <div
        v-else
        class="card data-table"
      >
        <div class="data-row data-head history-grid">
          <span>{{ $t('settings.revisionCols.revision') }}</span>
          <span>{{ $t('settings.revisionCols.changedBy') }}</span>
          <span>{{ $t('settings.revisionCols.reason') }}</span>
          <span>{{ $t('settings.revisionCols.name') }}</span>
          <span>{{ $t('settings.revisionCols.visibility') }}</span>
          <span>{{ $t('settings.revisionCols.updatedAt') }}</span>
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
    </template>
  </section>
</template>

<style scoped>
.security-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 18px;
}
.security-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}
.security-card__heading {
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
}
.security-card__heading h2,
.security-card__heading p {
  margin: 0;
}
.security-card__heading p {
  margin-top: 6px;
}
.security-submit {
  align-self: flex-start;
  min-width: 132px;
}
</style>
