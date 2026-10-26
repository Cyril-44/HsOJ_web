<script setup lang="ts">
import { useNotificationMessage } from '../../../shared/notifications/notifications'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useLocale } from '../../../shared/i18n/useLocale'
import { getApiErrorMessage } from '../../../shared/api/http'
import { contestApi } from '../api'
import {
  formatPenaltyMinutes,
  formatSubmissionUsage,
  scoreboardPolicy,
  type ScoreboardTiming,
} from '../scoreboard-policy'
import type {
  ContestFormat,
  Scoreboard,
  ScoreboardEntry,
  ScoreboardProblemEntry,
} from '../types'

/**
 * 赛制感知榜单渲染引擎。
 *
 * 视图切换依据 `scoreboard-policy.ts` 的纯函数策略：
 * - fully_open：实时刷新（15s），突出最高分与最早通过；
 * - csp：进行中隐藏榜单入口，提示「成绩赛后公布，仅保留最后一次提交」；
 * - noi：参赛者视角隐藏总榜，仅展示单题得分与提交次数配额（x/limit）；
 * - acm：AC 数 + 罚时 + 气泡格；进入封榜窗口自动切换「已封榜」样式并
 *   暂停轮询，管理员（isManager / freeze.bypassed）始终实时。
 *
 * 服务端返回的 ScoreboardFreeze 为最终真值（freeze.isFrozen），
 * 本地时间预判只用于首屏与轮询调度，避免客户端时钟误差。
 */
const props = withDefaults(
  defineProps<{
    domainId: string
    contestId: string
    format: ContestFormat
    timing: ScoreboardTiming
    /** 赛事管理员/域管理员：csp/noi 进行中与封榜期均看实时榜。 */
    isManager?: boolean
    myUserId?: string
    /** NOI 参赛者视角：单题提交次数配额（label → 已用/上限）。 */
    noiUsage?: Record<string, { used: number; limit?: number }>
    /** NOI 参赛者视角：自己的成绩行（总榜被隐藏时展示）。 */
    ownEntry?: ScoreboardEntry
  }>(),
  { isManager: false, myUserId: '', noiUsage: undefined, ownEntry: undefined },
)

const { locale } = useLocale()

const board = ref<Scoreboard | null>(null)
const isLoading = ref(true)
const errorMessage = useNotificationMessage('error')
const hiddenCode = ref('') // 403 scoreboard_hidden 等服务端策略码
const now = ref(new Date())
let pollTimer: ReturnType<typeof setInterval> | null = null
let clockTimer: ReturnType<typeof setInterval> | null = null

const policy = computed(() =>
  scoreboardPolicy(props.format, props.timing, {
    isManager: props.isManager,
    now: now.value,
  }),
)

/** 服务端 freeze 优先于本地时间预判。 */
const isFrozen = computed(
  () => board.value?.freeze.isFrozen ?? policy.value.isFrozen,
)
const freezeBypassed = computed(() => board.value?.freeze.bypassed ?? false)

const visibility = computed(() => {
  if (hiddenCode.value === 'scoreboard_hidden') {
    // 403 语义按赛制映射：csp → 赛后放榜提示；noi → 仅自己可见。
    return props.format === 'csp' ? 'hidden-until-end' : 'own-only'
  }
  return policy.value.visibility
})

const formatLabelKey = computed(() => `contest.format.${props.format}`)

const problemLabels = computed<string[]>(() => {
  const first = board.value?.entries[0]?.problems ?? []
  if (first.length > 0) return first.map((cell) => cell.label)
  if (props.ownEntry) return props.ownEntry.problems.map((cell) => cell.label)
  return Object.keys(props.noiUsage ?? {})
})

/** fully_open：每题最早通过的 userId，用于「一血」高亮。 */
const firstSolveOwners = computed<Map<string, string>>(() => {
  const earliest = new Map<string, { userId: string; at: string }>()
  for (const entry of board.value?.entries ?? []) {
    for (const cell of entry.problems) {
      if (!cell.isSolved || !cell.firstSolvedAt) continue
      const current = earliest.get(cell.label)
      if (!current || cell.firstSolvedAt < current.at) {
        earliest.set(cell.label, {
          userId: entry.userId,
          at: cell.firstSolvedAt,
        })
      }
    }
  }
  return new Map(Array.from(earliest, ([label, info]) => [label, info.userId]))
})

/** fully_open 总分最高分（榜单第一名），用于突出显示。 */
const topTotalScore = computed(() => {
  if (props.format !== 'fully_open') return null
  const scores = (board.value?.entries ?? []).map(
    (entry) => entry.totalScore ?? 0,
  )
  return scores.length > 0 ? Math.max(...scores) : null
})

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(
    locale.value === 'zh-CN' ? 'zh-CN' : 'en-US',
    {
      hour12: false,
    },
  )
}

async function loadBoard() {
  isLoading.value = !board.value
  errorMessage.value = ''
  try {
    board.value = await contestApi.scoreboard(props.domainId, props.contestId)
    hiddenCode.value = ''
  } catch (error: unknown) {
    const code = extractErrorCode(error)
    if (code === 'scoreboard_hidden') {
      // 赛制策略：不是错误，切换为对应隐藏视图。
      hiddenCode.value = code
    } else {
      errorMessage.value = getApiErrorMessage(error)
    }
  } finally {
    isLoading.value = false
    schedulePolling()
  }
}

function extractErrorCode(error: unknown): string {
  const details = (
    error as { response?: { data?: { error?: { code?: string } } } }
  )?.response?.data?.error
  return details?.code ?? ''
}

/** 按策略调度轮询：hidden/own-only/封榜/已结束 → 不轮询。 */
function schedulePolling() {
  stopPolling()
  const interval = policy.value.refreshIntervalMs
  const frozenPaused =
    isFrozen.value && !freezeBypassed.value && !props.isManager
  if (!interval || frozenPaused) return
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') void loadBoard()
  }, interval)
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
}

function cellClass(
  cell: ScoreboardProblemEntry,
  entry: ScoreboardEntry,
): string[] {
  const classes = ['score-cell']
  if (cell.frozen) classes.push('score-cell--frozen')
  if (cell.isSolved) classes.push('score-cell--solved')
  if (firstSolveOwners.value.get(cell.label) === entry.userId) {
    classes.push('score-cell--first')
  }
  return classes
}

function acmCellText(cell: ScoreboardProblemEntry): string {
  if (cell.frozen) return '❄?'
  if (cell.isSolved) {
    const penalty = formatPenaltyMinutes(cell.penaltyMinutes ?? 0)
    return cell.attempts && cell.attempts > 1
      ? `+${cell.attempts - 1} ${penalty}`
      : penalty
  }
  if (cell.attempts) return `−${cell.attempts}`
  return ''
}

function openCellText(cell: ScoreboardProblemEntry): string {
  if (cell.frozen) return '❄?'
  return cell.score !== undefined ? String(Math.round(cell.score)) : ''
}

onMounted(() => {
  void loadBoard()
  // 分钟级时钟驱动封榜窗口/赛程切换的本地预判。
  clockTimer = setInterval(() => {
    now.value = new Date()
  }, 30_000)
})

onBeforeUnmount(() => {
  stopPolling()
  if (clockTimer) clearInterval(clockTimer)
})
</script>

<template>
  <section class="scoreboard card">
    <header class="scoreboard-header">
      <h2>{{ $t('contest.rank') }}</h2>
      <div class="scoreboard-meta">
        <span class="scoreboard-format">{{ $t(formatLabelKey) }}</span>
        <span v-if="board" class="muted"
          >{{ $t('scoreboard.generatedAt') }}
          {{ formatDateTime(board.generatedAt) }}</span
        >
      </div>
    </header>

    <!-- ACM 封榜横幅：暂停实时更新；管理员视角显示未遮蔽提示 -->
    <div
      v-if="isFrozen"
      class="scoreboard-freeze-banner"
      :class="{
        'scoreboard-freeze-banner--bypassed': freezeBypassed || isManager,
      }"
    >
      <template v-if="freezeBypassed || isManager">
        ❄ {{ $t('scoreboard.frozenBypassed') }}
      </template>
      <template v-else> ❄ {{ $t('scoreboard.frozen') }} </template>
    </div>

    <!-- CSP：进行中隐藏任何分数与榜单入口 -->
    <div
      v-if="visibility === 'hidden-until-end'"
      class="status-card scoreboard-notice"
    >
      <p>{{ $t('scoreboard.cspHidden') }}</p>
    </div>

    <!-- NOI：参赛者只能看自己 -->
    <div v-else-if="visibility === 'own-only'" class="scoreboard-own">
      <p class="muted">
        {{ $t('scoreboard.noiHidden') }}
      </p>
      <div v-if="ownEntry" class="own-entry">
        <h3>{{ $t('scoreboard.ownScores') }}</h3>
        <div class="own-grid">
          <div
            v-for="cell in ownEntry.problems"
            :key="cell.label"
            class="own-cell card"
          >
            <span class="own-label">{{ cell.label }}</span>
            <strong>{{ Math.round(cell.score) }}</strong>
          </div>
        </div>
      </div>
      <div
        v-if="noiUsage && Object.keys(noiUsage).length > 0"
        class="own-usage"
      >
        <h3>{{ $t('scoreboard.noiQuota') }}</h3>
        <div class="own-grid">
          <div
            v-for="(usage, label) in noiUsage"
            :key="label"
            class="own-cell card"
          >
            <span class="own-label">{{ label }}</span>
            <strong
              :class="{
                'quota-exhausted':
                  usage.limit !== undefined && usage.used >= usage.limit,
              }"
            >
              {{ formatSubmissionUsage(usage.used, usage.limit) }}
            </strong>
          </div>
        </div>
      </div>
    </div>

    <!-- 错误 -->
    <div v-else-if="errorMessage" class="status-card scoreboard-notice">
      <button class="secondary" type="button" @click="loadBoard">
        {{ $t('common.retry') }}
      </button>
    </div>

    <div v-else-if="isLoading" class="status-card">
      {{ $t('common.loading') }}
    </div>

    <!-- 实时榜：fully_open / acm（及赛后 csp/noi、管理员视角） -->
    <div
      v-else-if="board"
      class="scoreboard-table"
      :class="{
        'scoreboard-table--frozen': isFrozen && !freezeBypassed && !isManager,
      }"
    >
      <table>
        <thead>
          <tr>
            <th class="col-rank">#</th>
            <th class="col-user">
              {{ $t('scoreboard.participant') }}
            </th>
            <!-- ACM：AC 数 + 罚时；fully_open：总分 -->
            <template v-if="format === 'acm'">
              <th class="col-total">
                {{ $t('scoreboard.solved') }}
              </th>
              <th class="col-total">
                {{ $t('scoreboard.penalty') }}
              </th>
            </template>
            <template v-else>
              <th class="col-total">
                {{ $t('scoreboard.totalScore') }}
              </th>
              <th v-if="format === 'cf'" class="col-total">
                {{ $t('contest.totalDuration') }}
              </th>
            </template>
            <th v-for="label in problemLabels" :key="label" class="col-problem">
              {{ label }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="entry in board.entries"
            :key="entry.userId"
            :class="{ 'row-me': entry.userId === myUserId }"
          >
            <td class="col-rank">
              {{ entry.rank }}
            </td>
            <td class="col-user">
              <RouterLink :to="`/users/${entry.userId}/profile`">
                {{ entry.displayName ?? entry.userId }}
              </RouterLink>
            </td>
            <template v-if="format === 'acm'">
              <td class="col-total">
                <span class="acm-solved">{{ entry.solvedCount ?? 0 }}</span>
              </td>
              <td class="col-total">
                {{ formatPenaltyMinutes(entry.penaltyMinutes ?? 0) }}
              </td>
            </template>
            <template v-else>
              <td
                class="col-total"
                :class="{
                  'top-score':
                    topTotalScore !== null &&
                    (entry.totalScore ?? 0) === topTotalScore &&
                    topTotalScore > 0,
                }"
              >
                {{ Math.round(entry.totalScore ?? 0) }}
              </td>
              <td v-if="format === 'cf'" class="col-total">
                {{ formatPenaltyMinutes(entry.penaltyMinutes ?? 0) }}
              </td>
            </template>
            <td
              v-for="cell in entry.problems"
              :key="cell.label"
              class="col-problem"
              :class="cellClass(cell, entry)"
            >
              <template v-if="format === 'acm'">
                {{ acmCellText(cell) }}
              </template>
              <template v-else>
                <span class="open-score">{{ openCellText(cell) }}</span>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.scoreboard-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

.scoreboard-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 13px;
}

.scoreboard-format {
  padding: 2px 10px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--accent, #4c6ef5) 15%, transparent);
  font-weight: 600;
}

.scoreboard-freeze-banner {
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, #22303f 85%, transparent);
  color: #a5c8e1;
  border: 1px dashed #5c7d9c;
}

.scoreboard-freeze-banner--bypassed {
  border-style: solid;
  color: #2f9e6e;
  border-color: #2f9e6e;
}

.scoreboard-table--frozen table {
  filter: saturate(0.7);
}

.scoreboard-table table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}

.scoreboard-table th,
.scoreboard-table td {
  padding: 8px 10px;
  text-align: center;
  border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);
}

.scoreboard-table .col-user {
  text-align: left;
}

.scoreboard-table .col-problem {
  min-width: 64px;
}

.score-cell--solved {
  color: #2f9e6e;
  font-weight: 600;
}

.score-cell--first {
  box-shadow: inset 0 -2px 0 #e8b93e;
}

.score-cell--frozen {
  color: #8a97a5;
  background: repeating-linear-gradient(
    45deg,
    transparent,
    transparent 6px,
    color-mix(in srgb, currentColor 6%, transparent) 6px,
    color-mix(in srgb, currentColor 6%, transparent) 12px
  );
}

.top-score {
  font-weight: 700;
  color: #e8b93e;
}

.acm-solved {
  display: inline-block;
  min-width: 1.5em;
  color: #2f9e6e;
  font-weight: 700;
}

.row-me {
  background: color-mix(in srgb, #4c6ef5 10%, transparent);
}

.scoreboard-notice {
  text-align: center;
}

.scoreboard-own .own-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin: 12px 0;
}

.own-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 88px;
  padding: 10px;
}

.own-label {
  font-size: 13px;
  opacity: 0.75;
}

.quota-exhausted {
  color: #e5484d;
}
</style>
