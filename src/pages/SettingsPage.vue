<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { authApi } from '../features/auth/api'
import { useAuthStore } from '../features/auth/stores/auth'
import type { PreferencesRevision } from '../features/auth/types'
import { getApiErrorMessage } from '../shared/api/http'
import {
  validateConfirmed,
  validateEmail,
  validatePassword,
} from '../shared/forms/validation'
import ReasonAction from '../shared/components/ReasonAction.vue'
import type { Locale } from '../shared/i18n/types'
import { useLocale } from '../shared/i18n/useLocale'
import AvatarSourceField from '../features/file/AvatarSourceField.vue'
import BackgroundImagePreference from '../features/file/BackgroundImagePreference.vue'
import { isAvatarSourceValid } from '../features/file/avatar-source'
import {
  panelBackdropBlurEnabled,
  setPanelBackdropBlurEnabled,
} from '../shared/theme/panelBackdropBlur'

type SettingsAction = 'profile' | 'preferences' | 'email' | 'password'
type ProfileField = 'displayName' | 'bio' | 'signature' | 'avatarUrl'

const auth = useAuthStore()
const { t } = useI18n()
const { locale: currentLocale, setLocale } = useLocale()
const locale = ref<Locale>(currentLocale.value)
const displayName = ref('')
const bio = ref('')
const signature = ref('')
const avatarUrl = ref('')
const avatarUploading = ref(false)
const defaultCodeOpen = ref(false)
const emailCurrentPassword = ref('')
const passwordCurrentPassword = ref('')
const newEmail = ref('')
const newPassword = ref('')
const confirmNewPassword = ref('')
const isLoading = ref(true)
const isProfileLoading = ref(false)
const isProfileLoaded = ref(false)
const didProfileLoadFail = ref(false)
const profileForm = ref<HTMLFormElement | null>(null)
const busyAction = ref<SettingsAction | null>(null)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success')
const profileLoadError = useNotificationMessage('error')
const editedProfileFields = new Set<ProfileField>()
const preferencesHistory = ref<PreferencesRevision[]>([])
const preferencesHistoryLoading = ref(false)
const preferencesHistoryError = ref('')

function isSaving(action: SettingsAction) {
  return busyAction.value === action
}

function savingLabel(action: SettingsAction) {
  return isSaving(action) ? t('common.saving') : t('common.save')
}

async function loadSettings() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    if (!auth.user) await auth.loadCurrentUser()
    if (!auth.user) return
    displayName.value = auth.user.displayName
    defaultCodeOpen.value = auth.user.defaultCodeOpen
    locale.value = auth.user.preferredLocale
    setLocale(locale.value)
    await loadProfile()
    await loadPreferencesHistory()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function loadProfile() {
  if (!auth.user) return
  isProfileLoading.value = true
  profileLoadError.value = ''
  try {
    applyLoadedProfile(await authApi.publicProfile(auth.user.id))
    isProfileLoaded.value = true
    didProfileLoadFail.value = false
  } catch (error: unknown) {
    isProfileLoaded.value = false
    didProfileLoadFail.value = true
    profileLoadError.value = getApiErrorMessage(error)
  } finally {
    isProfileLoading.value = false
  }
}

function applyLoadedProfile(profile: {
  displayName: string
  bio: string
  signature: string
  avatarUrl: string
}) {
  if (!editedProfileFields.has('displayName'))
    displayName.value = profile.displayName
  if (!editedProfileFields.has('bio')) bio.value = profile.bio
  if (!editedProfileFields.has('signature')) signature.value = profile.signature
  if (!editedProfileFields.has('avatarUrl')) avatarUrl.value = profile.avatarUrl
  editedProfileFields.clear()
}

function markProfileEdited(field: ProfileField) {
  editedProfileFields.add(field)
}

watch(() => auth.user?.id, () => { avatarUploading.value = false })

async function run(
  action: SettingsAction,
  work: () => Promise<void>,
  success: string,
) {
  busyAction.value = action
  actionMessage.value = ''
  errorMessage.value = ''
  try {
    await work()
    actionMessage.value = success
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    busyAction.value = null
  }
}

function automaticSaveReason() {
  return t('profileRevision.manualSave')
}

function saveProfile(reason: string) {
  if (!isProfileLoaded.value || isProfileLoading.value) return
  if (avatarUploading.value) return
  actionMessage.value = ''
  errorMessage.value = ''
  if (!displayName.value.trim()) {
    errorMessage.value = t('settings.messages.displayNameRequired')
    profileForm.value?.reportValidity()
    return
  }
  if (!profileForm.value?.reportValidity()) return
  if (!isAvatarSourceValid(avatarUrl.value)) {
    errorMessage.value = t('profileImage.invalidUrl')
    return
  }
  void run(
    'profile',
    async () => {
      const revision = await authApi.updateProfile({
        displayName: displayName.value.trim(),
        bio: bio.value,
        signature: signature.value,
        avatarUrl: avatarUrl.value,
        reason: reason.trim() || automaticSaveReason(),
      })
      applyLoadedProfile(revision.profile)
      if (auth.user?.id === revision.profile.userId) {
        auth.user = { ...auth.user, displayName: revision.profile.displayName }
      }
    },
    t('settings.messages.profileSaved'),
  )
}

async function loadPreferencesHistory() {
  preferencesHistoryLoading.value = true
  preferencesHistoryError.value = ''
  try {
    preferencesHistory.value = (await authApi.preferencesHistory()).items
  } catch (error: unknown) {
    preferencesHistoryError.value = getApiErrorMessage(error)
  } finally {
    preferencesHistoryLoading.value = false
  }
}

function savePreferences() {
  void run(
    'preferences',
    async () => {
      auth.user = await authApi.updatePreferences({
        preferredLocale: locale.value,
        defaultCodeOpen: defaultCodeOpen.value,
        reason: t('profileRevision.manualSave'),
      })
      setLocale(locale.value)
      await loadPreferencesHistory()
    },
    t('settings.messages.prefsSaved'),
  )
}

function restorePreferences(revision: PreferencesRevision, reason: string) {
  void run(
    'preferences',
    async () => {
      await authApi.restorePreferencesHistory(revision.id, reason)
      auth.user = {
        ...auth.user!,
        preferredLocale: revision.preferences.preferredLocale,
        defaultCodeOpen: revision.preferences.defaultCodeOpen,
      }
      locale.value = revision.preferences.preferredLocale
      defaultCodeOpen.value = revision.preferences.defaultCodeOpen
      setLocale(locale.value)
      await loadPreferencesHistory()
    },
    t('settings.messages.prefsSaved'),
  )
}

function changeEmail() {
  actionMessage.value = ''
  errorMessage.value = ''
  // 先核验邮箱格式/长度，再补当前密码必填。
  const issue =
    validateEmail(newEmail.value) ??
    (emailCurrentPassword.value ? null : t('settings.messages.emailRequired'))
  if (issue) {
    errorMessage.value = issue
    return
  }
  void run(
    'email',
    async () => {
      await auth.applyAuth(
        await authApi.changeEmail({
          currentPassword: emailCurrentPassword.value,
          newEmail: newEmail.value,
        }),
      )
      emailCurrentPassword.value = ''
      newEmail.value = ''
    },
    t('settings.messages.emailSaved'),
  )
}

function changePassword() {
  actionMessage.value = ''
  errorMessage.value = ''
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
  void run(
    'password',
    async () => {
      await authApi.changePassword({
        currentPassword: passwordCurrentPassword.value,
        newPassword: newPassword.value,
      })
      passwordCurrentPassword.value = ''
      newPassword.value = ''
      confirmNewPassword.value = ''
    },
    t('settings.messages.passwordSaved'),
  )
}

onMounted(loadSettings)
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <h1>{{ $t('profile.tabs.settings') }}</h1>
      </div>
    </div>

    <div v-if="isLoading" class="card status-card">
      {{ $t('common.loading') }}
    </div>

    <div v-else class="settings-grid">
      <form
        ref="profileForm"
        class="card settings-card profile-card"
        @submit.prevent="saveProfile(automaticSaveReason())"
      >
        <div class="settings-card__heading">
          <h2>{{ $t('settings.profileTitle') }}</h2>
          <p class="muted">
            {{ $t('settings.profileHint') }}
          </p>
        </div>
        <p v-if="profileLoadError" class="muted">
          {{ profileLoadError }}
        </p>
        <div class="form-grid">
          <label>
            {{ $t('settings.displayName') }}
            <input
              v-model="displayName"
              maxlength="128"
              required
              @input="markProfileEdited('displayName')"
            />
          </label>
          <div class="span-2 avatar-source-label">
            <span>{{ $t('settings.avatarUrl') }}</span>
            <AvatarSourceField
              :key="auth.user?.id ?? 'profile'"
              v-model="avatarUrl"
              :input-label="$t('settings.avatarUrl')"
              :disabled="busyAction !== null"
              @uploading="avatarUploading = $event"
              @update:model-value="markProfileEdited('avatarUrl')"
            />
          </div>
          <label class="span-2">
            {{ $t('settings.bio') }}
            <textarea
              v-model="bio"
              rows="3"
              maxlength="4096"
              @input="markProfileEdited('bio')"
            />
          </label>
          <label class="span-2">
            {{ $t('settings.signature') }}
            <textarea
              v-model="signature"
              rows="2"
              maxlength="512"
              @input="markProfileEdited('signature')"
            />
          </label>
        </div>
        <button
          v-if="didProfileLoadFail"
          class="secondary"
          type="button"
          :disabled="isProfileLoading || busyAction !== null"
          @click="loadProfile"
        >
          {{ isProfileLoading ? $t('common.loading') : $t('common.retry') }}
        </button>
        <ReasonAction
          :action-label="savingLabel('profile')"
          :auto-reason="automaticSaveReason()"
          button-class="primary"
          :disabled="
            busyAction !== null || avatarUploading || isProfileLoading || !isProfileLoaded
          "
          @run="saveProfile"
        />
      </form>

      <form class="card settings-card" @submit.prevent="savePreferences">
        <div class="settings-card__heading">
          <h2>{{ $t('settings.prefTitle') }}</h2>
          <p class="muted">
            {{ $t('settings.prefHint') }}
          </p>
        </div>
        <label>
          {{ $t('settings.language') }}
          <select v-model="locale" @change="setLocale(locale)">
            <option value="zh-CN">中文</option>
            <option value="en-US">English</option>
          </select>
        </label>
        <label class="checkbox-label">
          <input v-model="defaultCodeOpen" type="checkbox" />
          {{ $t('settings.defaultCodeOpen') }}
        </label>
        <label class="checkbox-label">
          <input
            :checked="panelBackdropBlurEnabled"
            type="checkbox"
            @change="setPanelBackdropBlurEnabled(($event.target as HTMLInputElement).checked)"
          />
          {{ $t('settings.panelBackdropBlur') }}
        </label>
        <BackgroundImagePreference :user-id="auth.user?.id" />
        <button
          class="primary settings-submit"
          type="submit"
          :disabled="busyAction !== null"
        >
          {{ savingLabel('preferences') }}
        </button>
        <details class="preferences-history">
          <summary>{{ $t('settings.preferencesHistory.title') }}</summary>
          <p v-if="preferencesHistoryError" class="muted" role="alert">
            {{ preferencesHistoryError }}
            <button class="secondary" type="button" @click="loadPreferencesHistory">{{ $t('common.retry') }}</button>
          </p>
          <p v-else-if="preferencesHistoryLoading" class="muted">{{ $t('common.loading') }}</p>
          <p v-else-if="!preferencesHistory.length" class="muted">{{ $t('settings.preferencesHistory.empty') }}</p>
          <ol v-else class="preferences-history__list">
            <li v-for="revision in preferencesHistory" :key="revision.id">
              <div>
                <strong>{{ $t('settings.preferencesHistory.revision', { number: revision.revisionNo }) }}</strong>
                <span class="muted">{{ new Date(revision.createdAt).toLocaleString() }}</span>
                <p>{{ revision.preferences.preferredLocale }} · {{ revision.preferences.defaultCodeOpen ? $t('settings.defaultCodeOpen') : $t('settings.preferencesHistory.codeClosed') }}</p>
                <p v-if="revision.reason" class="muted">{{ revision.reason }}</p>
              </div>
              <ReasonAction
                :action-label="$t('settings.preferencesHistory.restore')"
                :auto-reason="$t('settings.preferencesHistory.restoreReason')"
                button-class="secondary"
                :disabled="busyAction !== null || preferencesHistoryLoading"
                @run="restorePreferences(revision, $event)"
              />
            </li>
          </ol>
        </details>
      </form>

      <form class="card settings-card" @submit.prevent="changeEmail">
        <div class="settings-card__heading">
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
          />
        </label>
        <label>
          {{ $t('settings.newEmail') }}
          <input
            v-model="newEmail"
            type="email"
            autocomplete="email"
            required
            maxlength="320"
          />
        </label>
        <button
          class="primary settings-submit"
          type="submit"
          :disabled="busyAction !== null"
        >
          {{
            isSaving('email')
              ? $t('settings.updating')
              : $t('settings.updateEmail')
          }}
        </button>
      </form>

      <form class="card settings-card" @submit.prevent="changePassword">
        <div class="settings-card__heading">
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
          />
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
          />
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
          />
        </label>
        <button
          class="primary settings-submit"
          type="submit"
          :disabled="busyAction !== null"
        >
          {{
            isSaving('password')
              ? $t('settings.updating')
              : $t('settings.updatePassword')
          }}
        </button>
      </form>
    </div>
  </section>
</template>

<style scoped>
.settings-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  align-items: start;
  max-width: 960px;
  margin-top: 16px;
}

.settings-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 20px;
}

.settings-card.profile-card {
  align-items: stretch;
  text-align: left;
}

.settings-card :deep(label:not(.checkbox-label)) {
  max-width: 100%;
}

.settings-card input:not([type='checkbox']),
.settings-card select {
  box-sizing: border-box;
  width: 100%;
  max-width: 320px;
  min-width: 0;
  min-height: 34px;
  padding: 6px 9px;
}

.settings-card textarea {
  box-sizing: border-box;
  width: 100%;
  max-width: 100%;
  min-height: 34px;
  padding: 6px 9px;
  resize: vertical;
}

.settings-card .form-grid label.span-2 {
  grid-column: auto;
}

.settings-card .checkbox-label input {
  margin: 0;
}

.settings-card__heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--border);
}

.settings-card__heading h2,
.settings-card__heading p {
  margin: 0;
}

.settings-card .form-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
}

.settings-submit {
  align-self: flex-start;
  min-width: 132px;
}

.preferences-history {
  width: 100%;
  border-top: 1px solid var(--border);
  padding-top: 10px;
}

.preferences-history summary {
  cursor: pointer;
  font-weight: 600;
}

.preferences-history__list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-left: 20px;
}

.preferences-history__list li {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.preferences-history__list p {
  margin: 4px 0;
}

.preferences-history__list .muted {
  display: block;
}

@media (max-width: 760px) {
  .settings-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .settings-card input:not([type='checkbox']),
  .settings-card select {
    max-width: 100%;
  }
}
</style>
