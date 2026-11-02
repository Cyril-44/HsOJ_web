<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { admissionApi, type TeamInvitation } from '../features/social/api'
import { domainApi, toMembership } from '../shared/domain/api'
import { useDomainStore } from '../shared/domain/stores/domain'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'
const route = useRoute(),
  router = useRouter()
const invitation = ref<TeamInvitation>(),
  loading = ref(true),
  busy = ref(false)
const error = useNotificationMessage('error')
const available = computed(
  () =>
    invitation.value?.enabled &&
    new Date(invitation.value.expiresAt).getTime() > Date.now() &&
    invitation.value.uses < invitation.value.maxUses,
)
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})
async function load() {
  loading.value = true
  try {
    const result = await admissionApi.invitation(String(route.params.id))
    if (!disposed) invitation.value = result
  } catch (cause) {
    if (!disposed) error.value = getApiErrorMessage(cause)
  } finally {
    if (!disposed) loading.value = false
  }
}
async function join() {
  if (busy.value) return
  busy.value = true
  try {
    const result = await admissionApi.accept(String(route.params.id))
    if (!disposed) {
      const me = await domainApi.me(result.teamId),
        user = useAuthStore().user
      if (user)
        useDomainStore().applyMembership(
          toMembership(result.teamId, user.id, me),
        )
      await router.push(`/team/${result.teamId}/home`)
    }
  } catch (cause) {
    if (!disposed) error.value = getApiErrorMessage(cause)
  } finally {
    if (!disposed) busy.value = false
  }
}
onMounted(load)
</script>
<template>
  <section class="page">
    <h1>{{ $t('social.invitations') }}</h1>
    <div
      v-if="loading"
      class="card"
      role="status"
    >
      {{ $t('common.loading') }}
    </div>
    <article
      v-else-if="invitation"
      class="card"
    >
      <h2>{{ invitation.teamName }}</h2>
      <p>
        {{ $t('social.expires') }}：{{
          new Date(invitation.expiresAt).toLocaleString()
        }}
      </p>
      <button
        class="primary"
        :disabled="busy || !available"
        @click="join"
      >
        {{
          $t(
            available
              ? 'social.acceptInvitation'
              : 'social.invitationUnavailable',
          )
        }}
      </button>
    </article>
    <button
      v-else
      @click="load"
    >
      {{ $t('common.retry') }}
    </button>
  </section>
</template>
