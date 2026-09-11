<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDomain } from '../domain/useDomain'
import { ensureRecaptchaV3Token } from '../domain/useRecaptcha'
import type { PermissionCode } from '../domain/types'

/**
 * 域感知回帖/评论框（讨论楼层与博客评论共用）。
 *
 * - 权限判定同时考虑角色基线与个人 allow/deny 覆盖：
 *   - 通过 → 正常输入框，提交前隐式刷新 reCAPTCHA v3 token
 *     （http 层自动附加 X-Recaptcha-Token）。
 *   - 被管理员独立关闭（override deny）→ 禁用输入框 + 提示
 *     「您的回帖权限已被管理员暂停」。
 *   - 角色不足（如团队域访客）→ 提示登录/加入团队。
 * - `locked` 为 true（讨论被锁定）时显示锁定提示。
 */
const props = withDefaults(
  defineProps<{
    /** 权限码：讨论跟帖 discussion.reply；博客评论 blog.comment。 */
    permission: PermissionCode
    /** 「回复某楼」目标楼层号（贴吧模式）；不传为普通发表。 */
    replyToFloor?: number
    placeholder?: string
    locked?: boolean
    isSubmitting?: boolean
  }>(),
  {
    replyToFloor: undefined,
    placeholder: '',
    locked: false,
    isSubmitting: false,
  },
)

const emit = defineEmits<{
  submitted: [payload: { body: string }]
}>()

const { verdict, isAuthenticated } = useDomain()

const permissionVerdict = computed(() => verdict(props.permission))
const suspendedByOverride = computed(
  () =>
    !permissionVerdict.value.granted &&
    permissionVerdict.value.source === 'override',
)
const needJoinOrLogin = computed(
  () =>
    !permissionVerdict.value.granted &&
    permissionVerdict.value.source !== 'override' &&
    permissionVerdict.value.source !== 'anonymous',
)

const body = ref('')
const localError = ref('')

async function submit() {
  const text = body.value.trim()
  if (!text) {
    localError.value = 'reply.emptyBody'
    return
  }
  localError.value = ''
  // 发帖类写操作：隐式 v3 人机验证（openapi x-hsoj-recaptcha: v3_score）。
  await ensureRecaptchaV3Token(props.permission.replace('.', '_'))
  emit('submitted', { body: text })
  body.value = ''
}
</script>

<template>
  <div class="reply-composer">
    <!-- 讨论被锁定 -->
    <div
      v-if="locked"
      class="card status-card"
    >
      <p class="muted">
        🔒 {{ $t('reply.locked') }}
      </p>
    </div>

    <!-- 权限通过：正常输入框 -->
    <template v-else-if="permissionVerdict.granted">
      <p
        v-if="replyToFloor"
        class="reply-to-banner"
      >
        {{ $t('reply.replyingTo', { floor: replyToFloor }) }}
      </p>
      <textarea
        v-model="body"
        rows="4"
        :placeholder="placeholder || $t('reply.placeholder')"
        :disabled="isSubmitting"
      />
      <p
        v-if="localError"
        class="error-message"
      >
        {{ $t(localError) }}
      </p>
      <div class="reply-actions">
        <button
          class="primary"
          type="button"
          :disabled="isSubmitting"
          @click="submit"
        >
          {{ $t('reply.submit') }}
        </button>
      </div>
    </template>

    <!-- 被管理员独立关闭回帖/评论权限：禁用输入框 + 暂停提示 -->
    <template v-else-if="suspendedByOverride">
      <textarea
        :value="$t('reply.suspendedPlaceholder')"
        rows="3"
        disabled
        class="reply-suspended"
      />
      <div class="reply-suspended-banner">
        <span>⚠️ {{ $t('reply.suspended') }}</span>
      </div>
    </template>

    <!-- 角色不足（团队域访客） -->
    <div
      v-else-if="needJoinOrLogin"
      class="card status-card"
    >
      <p class="muted">
        {{ $t('reply.needMembership') }}
      </p>
      <RouterLink
        v-if="!isAuthenticated"
        class="primary"
        :to="{ path: '/login' }"
      >
        {{ $t('common.login') }}
      </RouterLink>
    </div>
  </div>
</template>

<style scoped>
.reply-composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reply-to-banner {
  font-size: 13px;
  opacity: 0.8;
}

.reply-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.reply-suspended {
  opacity: 0.6;
}

.reply-suspended-banner {
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, #e5484d 12%, transparent);
  color: #e5484d;
  font-size: 14px;
}
</style>
