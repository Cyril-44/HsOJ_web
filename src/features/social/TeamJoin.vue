<script setup lang="ts">
import { ref } from 'vue'
import { teamApi } from '../team/api'
import { useWorkspace } from '../../shared/domain/useWorkspace'
import { useTeamStore } from '../../shared/domain/stores/team'
import { useAuthStore } from '../auth/stores/auth'
import { getApiErrorMessage } from '../../shared/api/http'
import { useNotificationMessage } from '../../shared/notifications/notifications'
const { teamId, teamRole, profile } = useWorkspace(),
  store = useTeamStore()
const message = ref(''),
  busy = ref(false),
  pending = ref(false)
const error = useNotificationMessage('error')
async function join() {
  const team = teamId.value
  if (!team) return
  busy.value = true
  try {
    const result = await teamApi.joinByUuid({
      uuid: team,
      message: message.value,
    })
    pending.value = result.status === 'pending'
    if (result.status === 'joined') {
      store.putProfile(result.team)
      const me = await teamApi.me(team)
      const user = useAuthStore().user
      if (user) store.applyMembership({
        teamId: team,
        userId: user.id,
        role: me.isMember ? (me.role ?? 'member') : 'guest',
        allowPermissions: me.allowPermissions ?? [],
        denyPermissions: me.denyPermissions ?? [],
      })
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
  v-if="teamRole === 'guest' && profile?.joinType !== 'closed'"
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
