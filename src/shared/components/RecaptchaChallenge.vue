<script setup lang="ts">
import { NModal } from 'naive-ui'
import { onBeforeUnmount, watch } from 'vue'
import { useRoute } from 'vue-router'
import RecaptchaV2 from './RecaptchaV2.vue'
import {
  cancelRecaptchaChallenges,
  finishRecaptchaChallenge,
  recaptchaChallenge,
} from '../domain/recaptcha-challenge'
const route = useRoute()
watch(() => route.fullPath, cancelRecaptchaChallenges)
onBeforeUnmount(cancelRecaptchaChallenges)
</script>

<template>
  <NModal
    :show="!!recaptchaChallenge"
    preset="card"
    :title="$t('captcha.title')"
    style="width: min(380px, 95vw)"
    :z-index="3000"
    @update:show="
      (show: boolean) => {
        if (!show) finishRecaptchaChallenge()
      }
    "
  >
    <RecaptchaV2
      v-if="recaptchaChallenge"
      @verified="finishRecaptchaChallenge"
    />
    <template #footer>
      <button
        type="button"
        @click="finishRecaptchaChallenge()"
      >
        {{ $t('common.cancel') }}
      </button>
    </template>
  </NModal>
</template>
