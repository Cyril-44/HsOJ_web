<script setup lang="ts">
import { ref } from 'vue'
import { teamApi } from '../team/api'
import { useDomain } from '../../shared/domain/useDomain'
import { useDomainStore } from '../../shared/domain/stores/domain'
import { domainApi, toMembership } from '../../shared/domain/api'
import { useAuthStore } from '../auth/stores/auth'
import { getApiErrorMessage } from '../../shared/api/http'
import { useNotificationMessage } from '../../shared/notifications/notifications'
const { domainId, role, profile } = useDomain(),
  store = useDomainStore()
const message = ref(''),
  busy = ref(false),
  pending = ref(false)
const error = useNotificationMessage('error')
async function join() {
  const team = domainId.value
  busy.value = true
  try {
    const result = await teamApi.joinByUuid({
      uuid: team,
      message: message.value,
    })
    pending.value = result.status === 'pending'
    if (result.status === 'joined') {
      store.putProfile(result.team)
      const me = await domainApi.me(team)
      const user = useAuthStore().user
      if (user) store.applyMembership(toMembership(team, user.id, me))
    }
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <form
    v-if="role === 'guest' && profile?.joinType !== 'closed'"
    class="team-join card"
    @submit.prevent="join"
  >
    <label v-if="profile?.joinType === 'invite'">{{ $t('social.applicationMessage')
    }}<input
      v-model="message"
      maxlength="2048"
      :disabled="busy || pending"
    ></label><button
      class="primary"
      :disabled="busy || pending"
      type="submit"
    >
      {{
        $t(
          pending
            ? 'social.pending'
            : profile?.joinType === 'open'
              ? 'social.joinNow'
              : 'social.requestJoin',
        )
      }}
    </button>
  </form>
</template>
<style scoped>
.team-join {
  display: flex;
  gap: 12px;
  align-items: end;
}
.team-join label {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
}
.team-join input {
  min-width: 0;
  width: 100%;
}
@media (max-width: 600px) {
  .team-join {
    flex-wrap: wrap;
  }
}
</style>
