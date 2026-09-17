<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { fileApi, downloadFile } from './api'
import type { DownloadPolicy, PolicyRevision } from './types'
import { notify } from '../../shared/notifications/notifications'
import { getApiErrorMessage } from '../../shared/api/http'
const props = defineProps<{ fileId: string }>()
const { t } = useI18n()
const policy = ref<DownloadPolicy | null>(null)
const allowed = ref(false)
const reason = ref('')
const busy = ref(false)
async function load() {
  busy.value = true
  try {
    policy.value = await fileApi.policy(props.fileId)
    allowed.value = policy.value.allowed
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    busy.value = false
  }
}
async function save() {
  if (busy.value || !reason.value.trim()) return
  busy.value = true
  try {
    await fileApi.setPolicy(props.fileId, allowed.value, reason.value)
    policy.value = await fileApi.policy(props.fileId)
    allowed.value = policy.value.allowed
    reason.value = ''
    notify(t('files.policySaved'), 'success')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  } finally {
    busy.value = false
  }
}
function selectSetting(revision: PolicyRevision) {
  allowed.value = revision.allowed
  reason.value = t('files.restoreReason', { n: revision.revisionNo })
}
async function download() {
  try {
    await downloadFile(props.fileId, `${props.fileId}.txt`, 'testdata')
  } catch (error) {
    notify(getApiErrorMessage(error), 'error')
  }
}
</script>
<template>
  <div class="card stack-form">
    <code>{{ fileId }}</code>
    <div class="button-row">
      <button
        class="small-button"
        type="button"
        :disabled="busy"
        @click="load"
      >
        {{ t('files.policy') }}
      </button>
      <button
        class="small-button"
        type="button"
        @click="download"
      >
        {{ t('files.downloadTestdata') }}
      </button>
    </div>
    <template v-if="policy">
      <p class="muted">
        {{ t('files.policyNote') }}
      </p>
      <label class="checkbox-label"><input
        v-model="allowed"
        type="checkbox"
        :disabled="busy"
      >{{
        t('files.allowDownload')
      }}</label>
      <label>{{ t('files.reason')
      }}<textarea
        v-model="reason"
        rows="2"
        maxlength="2048"
        :disabled="busy"
      />
      </label>
      <button
        class="primary"
        type="button"
        :disabled="busy || !reason.trim()"
        @click="save"
      >
        {{ t('common.save') }}
      </button>
      <p
        v-if="!policy.revisions.length"
        class="muted"
      >
        {{ t('files.defaultDenied') }}
      </p>
      <div
        v-for="revision in policy.revisions"
        :key="revision.revisionNo"
        class="card"
      >
        <strong>#{{ revision.revisionNo }} ·
          {{
            revision.allowed ? t('files.allowed') : t('files.denied')
          }}</strong>
        <p>{{ revision.reason }}</p>
        <p class="muted">
          {{ revision.changedBy }} ·
          {{ new Date(revision.createdAt).toLocaleString() }}
        </p>
        <button
          class="small-button"
          type="button"
          :disabled="busy"
          @click="selectSetting(revision)"
        >
          {{ t('files.restoreSetting') }}
        </button>
      </div>
    </template>
  </div>
</template>
