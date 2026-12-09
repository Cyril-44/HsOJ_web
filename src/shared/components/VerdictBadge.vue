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
    /** 进行中时以静态圆环展示进度（0–1）；未提供时保持转圈。 */
    progress?: number | null
  }>(),
  {
    verdictCode: null,
    verdict: null,
    status: null,
    size: 'md',
    progress: null,
  },
)

type BadgeStyle = { icon: string; cls: string; spin?: boolean }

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
  queued: { icon: '…', cls: 'verdict--queued' },
  running: { icon: '', cls: 'verdict--running', spin: true },
  terminated: { icon: '×', cls: 'verdict--skipped' },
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
  const status = (props.status || '').trim().toLowerCase()
  const code = (props.verdictCode || '').trim().toLowerCase()
  const raw = (props.verdictCode || props.verdict || props.status || '').trim()

  if (status === 'terminated') return 'terminated'

  if (
    (!code || code === 'pending') &&
    (status === 'running' || status === 'judging' || status === 'compiling')
  ) {
    return 'running'
  }
  if (
    (!code || code === 'pending') &&
    (status === 'queued' || status === 'waiting')
  ) {
    return 'queued'
  }
  if (code && code !== 'pending' && STYLES[code]) return code
  if (STYLES[raw]) return raw
  for (const [pattern, mapped] of ALIASES) {
    if (pattern.test(raw)) return mapped
  }
  // 任务态映射：排队(Waiting)为灰色；运行中(Running)为浅蓝色。
  if (/^(running|judging|compiling)$/i.test(raw)) return 'running'
  if (/^(queued|waiting)$/i.test(raw)) return 'queued'
  if (/^pending$/i.test(raw)) return 'pending'
  return raw ? 'unknown' : 'pending'
})

const style = computed<BadgeStyle>(() => {
  if (normalized.value === 'unknown') {
    return { icon: '?', cls: 'verdict--unknown' }
  }
  if (
    normalized.value === 'running' &&
    props.verdict?.trim().toLowerCase() === 'compiling'
  ) {
    return { icon: '', cls: 'verdict--running verdict--compiling', spin: true }
  }
  return STYLES[normalized.value] ?? { icon: '•', cls: 'verdict--unknown' }
})

const progressPercent = computed<number | null>(() => {
  const p = props.progress
  if (p === null || p === undefined || !Number.isFinite(p)) return null
  return Math.min(100, Math.max(0, p * 100))
})

const { t, te } = useI18n()

const label = computed(() => {
  if (normalized.value === 'terminated')
    return t('contest.batch.status.terminated')
  // 后端约定：徽章只认 verdictCode（已归一化）；verdict 原串仅作展示兜底。
  if (normalized.value === 'queued') return t('submission.phase.queued')
  if (normalized.value === 'running') {
    return props.verdict?.trim().toLowerCase() === 'compiling'
      ? t('submission.phase.compiling')
      : t('submission.phase.judging')
  }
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
    <svg
      v-if="style.spin && progressPercent !== null"
      class="verdict-progress"
      viewBox="0 0 12 12"
      aria-hidden="true"
    >
      <circle class="verdict-progress-track" cx="6" cy="6" r="5" />
      <circle
        class="verdict-progress-value"
        cx="6"
        cy="6"
        r="5"
        pathLength="100"
        :stroke-dasharray="`${progressPercent} 100`"
      />
    </svg>
    <span v-else-if="style.spin" class="verdict-spinner" aria-hidden="true" />
    <span v-else class="verdict-icon" aria-hidden="true">{{ style.icon }}</span>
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

.verdict-spinner {
  width: 11px;
  height: 11px;
  border: 2px solid color-mix(in srgb, currentColor 28%, transparent);
  border-top-color: currentColor;
  border-radius: 50%;
  animation: verdict-spin 0.8s linear infinite;
  flex: none;
}

.verdict-progress {
  width: 11px;
  height: 11px;
  flex: none;
  transform: rotate(-90deg);
}

.verdict-progress circle {
  fill: none;
  stroke-width: 2;
}

.verdict-progress-track {
  stroke: color-mix(in srgb, currentColor 28%, transparent);
}

.verdict-progress-value {
  stroke: currentColor;
  transition: stroke-dasharray 0.3s ease;
}

@keyframes verdict-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .verdict-spinner {
    animation: none;
  }
  .verdict-progress-value {
    transition: none;
  }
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

.verdict--running {
  color: light-dark(#0284c7, #38bdf8);
  background: color-mix(in srgb, #38bdf8 16%, transparent);
}

.verdict--compiling {
  color: light-dark(#b45309, #fbbf24);
  background: color-mix(in srgb, #f59e0b 16%, transparent);
}

.verdict--queued,
.verdict--skipped,
.verdict--pending,
.verdict--unknown {
  color: #8a97a5;
  background: color-mix(in srgb, #8a97a5 12%, transparent);
}
</style>
