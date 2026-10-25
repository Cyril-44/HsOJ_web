<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * 评测判定徽标：图标 + 颜色提高辨识度。
 * 输入兼容三类来源（按优先级）：
 * 1. 新契约的 verdictCode（SubmissionVerdict 枚举）；
 * 2. 旧 worker 的 verdict / status 自由文本（accepted、AC、TLE…）；
 * 3. 任务态 queued/running/done/failed（进行中/失败）。
 */
const props = withDefaults(
  defineProps<{
    verdictCode?: string | null
    verdict?: string | null
    status?: string | null
    size?: 'sm' | 'md'
  }>(),
  { verdictCode: null, verdict: null, status: null, size: 'md' },
)

type BadgeStyle = { icon: string; cls: string }

const STYLES: Record<string, BadgeStyle> = {
  accepted: { icon: '✓', cls: 'verdict--accepted' },
  wrong_answer: { icon: '✗', cls: 'verdict--wrong' },
  time_limit_exceeded: { icon: '⏱', cls: 'verdict--tle' },
  memory_limit_exceeded: { icon: '💾', cls: 'verdict--mle' },
  output_limit_exceeded: { icon: '📤', cls: 'verdict--mle' },
  runtime_error: { icon: '💥', cls: 'verdict--re' },
  compile_error: { icon: '🛠', cls: 'verdict--ce' },
  system_error: { icon: '⚠', cls: 'verdict--se' },
  uke: { icon: '⚠', cls: 'verdict--se' },
  skipped: { icon: '—', cls: 'verdict--skipped' },
  pending: { icon: '…', cls: 'verdict--pending' },
}

/** 旧自由文本 → 枚举（大小写/缩写/惯用词容错）。 */
const ALIASES: Array<[RegExp, string]> = [
  [/^(ac|accepted|ok)$/i, 'accepted'],
  [/^(wa|wrong[_ ]?answer)$/i, 'wrong_answer'],
  [/^(tle|time[_ ]?limit)$/i, 'time_limit_exceeded'],
  [/^(mle|mem(ory)?[_ ]?limit)$/i, 'memory_limit_exceeded'],
  [/^(ole|output[_ ]?limit)$/i, 'output_limit_exceeded'],
  [/^(re|runtime[_ ]?error|sig\w*)$/i, 'runtime_error'],
  [/^(ce|compile[_ ]?error|compilation)$/i, 'compile_error'],
  [/^(uke|unknown[_ ]?error)$/i, 'uke'],
  [/^(je|se|system|judge[_ ]?error|internal)$/i, 'system_error'],
  [/^(skipped|ignore[d]?)$/i, 'skipped'],
]

const normalized = computed<string>(() => {
  if (props.verdictCode && STYLES[props.verdictCode]) return props.verdictCode
  const raw = (props.verdictCode || props.verdict || props.status || '').trim()
  if (STYLES[raw]) return raw
  for (const [pattern, code] of ALIASES) {
    if (pattern.test(raw)) return code
  }
  // 任务态映射：排队/运行中 → pending；done 且无可识别判定 → accepted 兜底样式外。
  if (/^(queued|waiting)$/i.test(raw)) return 'pending'
  if (/^(running|judging|compiling)$/i.test(raw)) return 'pending'
  return raw ? 'unknown' : 'pending'
})

const style = computed<BadgeStyle>(() => {
  if (normalized.value === 'unknown') {
    return { icon: '?', cls: 'verdict--unknown' }
  }
  return STYLES[normalized.value] ?? { icon: '•', cls: 'verdict--unknown' }
})

const { t, te } = useI18n()

const label = computed(() => {
  // 后端约定：徽章只认 verdictCode（已归一化）；verdict 原串仅作展示兜底。
  if (normalized.value === 'pending' && props.status === 'queued')
    return t('submission.phase.queued')
  if (normalized.value === 'pending' && props.status === 'running')
    return t('submission.phase.judging')
  if (normalized.value !== 'unknown' && te(`verdict.${normalized.value}`)) {
    return t(`verdict.${normalized.value}`)
  }
  return props.verdictCode || props.verdict || props.status || normalized.value
})
</script>

<template>
  <span
    class="verdict-badge"
    :class="[style.cls, size === 'sm' ? 'verdict-badge--sm' : '']"
  >
    <span class="verdict-icon" aria-hidden="true">{{ style.icon }}</span>
    <span class="verdict-label">{{ label }}</span>
  </span>
</template>

<style scoped>
.verdict-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid currentColor;
  white-space: nowrap;
}

.verdict-badge--sm {
  font-size: 12px;
  padding: 1px 8px;
}

.verdict-icon {
  font-size: 12px;
  line-height: 1;
}

.verdict--accepted {
  color: #2f9e6e;
  background: color-mix(in srgb, #2f9e6e 10%, transparent);
}

.verdict--wrong {
  color: #e5484d;
  background: color-mix(in srgb, #e5484d 10%, transparent);
}

.verdict--re {
  color: #d9409f;
  background: color-mix(in srgb, #d9409f 10%, transparent);
}

.verdict--tle {
  color: #b8860b;
  background: color-mix(in srgb, #e8b93e 14%, transparent);
}

.verdict--mle {
  color: #d97a00;
  background: color-mix(in srgb, #d97a00 12%, transparent);
}

.verdict--ce {
  color: #6b7280;
  background: color-mix(in srgb, #6b7280 12%, transparent);
}

.verdict--se {
  color: #e5484d;
  background: color-mix(in srgb, #e5484d 8%, transparent);
  border-style: dashed;
}

.verdict--skipped,
.verdict--pending,
.verdict--unknown {
  color: #8a97a5;
  background: color-mix(in srgb, #8a97a5 10%, transparent);
}
</style>
