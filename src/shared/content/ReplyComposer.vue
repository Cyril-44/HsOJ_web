<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDomain } from '../domain/useDomain'
import { ensureRecaptchaV3Token } from '../domain/useRecaptcha'
import type { PermissionCode } from '../domain/types'
import type { Reply } from './types'
import MarkdownEditor from '../components/MarkdownEditor.vue'

/**
 * 域感知回帖/评论框（讨论楼层与博客评论共用）。
 *
 * - MarkdownEditor 编辑（与全站统一）；
 * - 回复某楼时自动预填引用脚手架：`> 回复 [@用户](/users/…)（#楼）：摘要`，
 *   渲染后用户名是可点击链接；
 * - 权限判定同时考虑角色基线与个人 allow/deny 覆盖：
 *   - 通过 → 提交前隐式刷新 reCAPTCHA v3 token（http 层自动附头）；
 *   - 被管理员独立关闭（override deny）→ 禁用 + 暂停提示；
 *   - 角色不足（团队域访客）→ 提示登录/加入团队；
 * - `locked` 为 true（讨论被锁定）时显示锁定提示。
 */
const props = withDefaults(
  defineProps<{
    /** 权限码：讨论跟帖 discussion.reply；博客评论 blog.comment。 */
    permission: PermissionCode
    /** 「回复某楼」的目标楼层（贴吧模式）；不传为普通发表。 */
    replyTarget?: Reply | null
    placeholder?: string
    locked?: boolean
    isSubmitting?: boolean
  }>(),
  {
    replyTarget: null,
    placeholder: '',
    locked: false,
    isSubmitting: false,
  },
)

const emit = defineEmits<{
  submitted: [payload: { body: string; parentId?: string }]
  'cancel-reply': []
}>()

const { t } = useI18n()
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
/** 最近一次预填的引用脚手架，用于取消回复时按需清空。 */
let lastScaffold = ''

/** 目标楼层正文摘要：去 Markdown 记号取首行，≤60 字。 */
function excerptOf(reply: Reply): string {
  const plain = reply.body
    .split('\n')
    .find((line) => line.trim() && !line.trimStart().startsWith('>'))
    ?.replace(/[#>*_`~\[\]()!-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const text = plain ?? ''
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

watch(
  () => props.replyTarget,
  (target) => {
    if (target) {
      // 引用脚手架用代码拼接而非 vue-i18n 插值：消息格式中 `@{...}`、
      // `[]()`、`#` 都是特殊字符，会令插值整体失效（占位符原样输出）。
      const name = target.authorDisplayName ?? target.authorId.slice(0, 8)
      const link = `/users/${target.authorId}/profile`
      const scaffold = `> ${t('reply.quotePrefix')} [@${name}](${link})（#${target.floor}）：${excerptOf(target)}`
      lastScaffold = scaffold
      body.value = `${scaffold}\n\n`
      return
    }
    // 取消回复：若正文仍是未编辑的脚手架则一并清空。
    if (lastScaffold && body.value === `${lastScaffold}\n\n`) body.value = ''
    lastScaffold = ''
  },
)

async function submit() {
  const text = body.value.trim()
  if (!text) {
    localError.value = 'reply.emptyBody'
    return
  }
  localError.value = ''
  // 发帖类写操作：隐式 v3 人机验证（openapi x-hsoj-recaptcha: v3_score）。
  await ensureRecaptchaV3Token(props.permission.replace('.', '_'))
  emit('submitted', { body: text, parentId: props.replyTarget?.id })
  body.value = ''
  lastScaffold = ''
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

    <!-- 权限通过：Markdown 编辑 + 引用横幅 -->
    <template v-else-if="permissionVerdict.granted">
      <div
        v-if="replyTarget"
        class="reply-target-banner"
      >
        <span>{{ $t('reply.replyingTo', { floor: replyTarget.floor }) }}</span>
        <button
          class="secondary-action"
          type="button"
          @click="emit('cancel-reply')"
        >
          {{ $t('common.cancel') }}
        </button>
      </div>
      <div class="editor-field">
        <MarkdownEditor
          v-model="body"
          height="180px"
          :placeholder="placeholder || $t('reply.placeholder')"
          :editor-id="`reply-composer-${permission}`"
        />
      </div>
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

.reply-target-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 13px;
  background: color-mix(in srgb, #4c6ef5 10%, transparent);
}

.reply-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.reply-suspended-banner {
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, #e5484d 12%, transparent);
  color: #e5484d;
  font-size: 14px;
}
</style>
