<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDomain } from '../../../shared/domain/useDomain'
import { ensureRecaptchaV3Token } from '../../../shared/domain/useRecaptcha'
import PermissionGuard from '../../../shared/components/PermissionGuard.vue'

/**
 * 域感知讨论回复框：降级展示的参考实现。
 *
 * - `discussion.reply` 判定同时考虑角色基线与个人覆盖：
 *   - 通过 → 正常输入框，提交前隐式刷新 reCAPTCHA v3 token
 *     （http 层自动附加 X-Recaptcha-Token 请求头）。
 *   - 被管理员独立关闭（override deny）→ 禁用输入框 + 明确提示
 *     「您的跟帖权限已被管理员暂停」，并给出申诉入口。
 *   - 角色不足（如团队外访客）→ 提示加入团队 / 登录。
 */
const props = withDefaults(
  defineProps<{
    discussionId: string
    parentId?: string
    placeholder?: string
  }>(),
  { parentId: undefined, placeholder: '' },
)

const emit = defineEmits<{
  submitted: [payload: { discussionId: string; parentId?: string; content: string }]
}>()

const { verdict, isAuthenticated } = useDomain()

const replyVerdict = computed(() => verdict('discussion.reply'))
const suspendedByOverride = computed(
  () => !replyVerdict.value.granted && replyVerdict.value.source === 'override',
)
const needJoinOrLogin = computed(
  () =>
    !replyVerdict.value.granted &&
    replyVerdict.value.source !== 'override' &&
    replyVerdict.value.source !== 'anonymous',
)

const content = ref('')
const isSubmitting = ref(false)
const errorMessage = ref('')

async function submit() {
  const text = content.value.trim()
  if (!text) {
    errorMessage.value = '回复内容不能为空'
    return
  }
  isSubmitting.value = true
  errorMessage.value = ''
  try {
    // 发帖类写操作：隐式 v3 人机验证（openapi x-hsoj-recaptcha: v3_score）。
    await ensureRecaptchaV3Token('discussion_reply')
    emit('submitted', {
      discussionId: props.discussionId,
      parentId: props.parentId,
      content: text,
    })
    content.value = ''
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <div class="discussion-reply-box">
    <!-- 权限通过：正常回复框 -->
    <template v-if="replyVerdict.granted">
      <textarea
        v-model="content"
        rows="4"
        :placeholder="placeholder || $t('discussion.replyPlaceholder')"
        :disabled="isSubmitting"
      />
      <p
        v-if="errorMessage"
        class="error-message"
      >
        {{ errorMessage }}
      </p>
      <div class="reply-actions">
        <button
          class="primary"
          type="button"
          :disabled="isSubmitting"
          @click="submit"
        >
          {{ $t('discussion.reply') }}
        </button>
      </div>
    </template>

    <!-- 被管理员独立关闭跟帖权限：禁用输入框 + 暂停提示 -->
    <template v-else-if="suspendedByOverride">
      <textarea
        :value="$t('discussion.replySuspendedPlaceholder')"
        rows="3"
        disabled
        class="reply-suspended"
      />
      <div class="reply-suspended-banner">
        <span>⚠️ {{ $t('discussion.replySuspended') }}</span>
        <PermissionGuard permission="discussion.create">
          <RouterLink
            class="secondary-action"
            :to="{ path: '/home' }"
          >
            {{ $t('discussion.replySuspendedAppeal') }}
          </RouterLink>
        </PermissionGuard>
      </div>
    </template>

    <!-- 角色不足（团队外访客） -->
    <div
      v-else-if="needJoinOrLogin"
      class="card status-card"
    >
      <p class="muted">
        {{ $t('discussion.replyNeedMembership') }}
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
.reply-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}

.reply-suspended {
  opacity: 0.6;
}

.reply-suspended-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, #e5484d 12%, transparent);
  color: #e5484d;
  font-size: 14px;
}
</style>
