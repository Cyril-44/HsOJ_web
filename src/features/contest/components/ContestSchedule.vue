<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
const props = defineProps<{ startsAt: string; endsAt: string; now: number }>()
const { t, locale } = useI18n()
const duration = computed(
  () =>
    Math.round(
      (Date.parse(props.endsAt) - Date.parse(props.startsAt)) / 360_000,
    ) / 10,
)
const progress = computed(() =>
  Math.max(
    0,
    Math.min(
      100,
      ((props.now - Date.parse(props.startsAt)) /
        (Date.parse(props.endsAt) - Date.parse(props.startsAt))) *
        100,
    ),
  ),
)
const time = (value: string) =>
  new Date(value).toLocaleString(locale.value, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
</script>
<template>
  <div
    class="contest-schedule"
    :aria-label="t('contest.schedule')"
  >
    <div class="schedule-times">
      <div>
        <small>{{ t('contest.startsAt') }}</small><time :datetime="startsAt">{{ time(startsAt) }}</time>
      </div>
      <span class="schedule-duration">{{
        t('contest.durationHours', { hours: duration })
      }}</span>
      <div>
        <small>{{ t('contest.endsAt') }}</small><time :datetime="endsAt">{{ time(endsAt) }}</time>
      </div>
    </div>
    <div
      class="schedule-track"
      role="progressbar"
      :aria-label="t('contest.schedule')"
      :aria-valuenow="Math.floor(progress)"
      aria-valuemin="0"
      aria-valuemax="100"
    >
      <span :style="{ width: `${progress}%` }" />
    </div>
  </div>
</template>
<style scoped>
.contest-schedule {
  width: min(570px, 100%);
  margin-top: 16px;
}
.schedule-times {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.schedule-times div {
  display: grid;
  gap: 4px;
}
.schedule-times div:last-child {
  text-align: right;
}
.schedule-times small {
  color: var(--muted);
  font-size: 11px;
}
.schedule-times time {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.schedule-duration {
  padding: 3px 8px;
  border-radius: 4px;
  font-size: 11px;
  color: var(--primary);
  background: var(--primary-soft);
  white-space: nowrap;
}
.schedule-track {
  height: 3px;
  margin-top: 12px;
  border-radius: 3px;
  background: var(--border);
  overflow: hidden;
}
.schedule-track span {
  display: block;
  height: 100%;
  background: var(--primary);
}
@media (max-width: 500px) {
  .schedule-times {
    gap: 8px;
  }
  .schedule-times time {
    font-size: 12px;
  }
  .schedule-duration {
    padding: 3px 5px;
  }
}
</style>
