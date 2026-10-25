<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { HomeCountdown } from '../../../shared/domain/types'
import { calendarDaysUntil } from '../countdown'

const props = defineProps<{
  events: HomeCountdown[]
  loading?: boolean
  failed?: boolean
}>()
const now = ref(new Date())
const entries = computed(() =>
  props.events.map((event) => ({
    ...event,
    days: calendarDaysUntil(event.date, now.value),
  })),
)
let timer: number | undefined
function tick() {
  now.value = new Date()
}
onMounted(() => {
  timer = window.setInterval(tick, 30_000)
  document.addEventListener('visibilitychange', tick)
})
onBeforeUnmount(() => {
  window.clearInterval(timer)
  document.removeEventListener('visibilitychange', tick)
})
</script>

<template>
  <section
    class="card countdown-card"
    :aria-label="$t('home.countdown')"
    :aria-busy="loading"
  >
    <header class="home-card-heading">
      <h2>{{ $t('home.countdown') }}</h2>
    </header>
    <ul
      v-if="entries.length"
      class="countdown-list"
    >
      <li
        v-for="event in entries"
        :key="event.id"
        class="countdown-event"
      >
        <div class="countdown-info">
          <h3>{{ event.name }}</h3>
          <time :datetime="event.date">{{ event.date }}</time>
        </div>
        <div
          class="countdown-days"
          :class="{ 'is-past': event.days !== null && event.days < 0 }"
        >
          <span
            v-if="event.days === 0"
            class="countdown-today"
          >{{
            $t('home.today')
          }}</span>
          <template v-else-if="event.days !== null">
            <span class="countdown-caption">{{
              event.days > 0 ? $t('home.remaining') : $t('home.elapsed')
            }}</span>
            <span><strong>{{ Math.abs(event.days) }}</strong>
              {{ $t('home.days') }}</span>
          </template>
        </div>
      </li>
    </ul>
    <p
      v-else
      class="home-card-empty"
      role="status"
    >
      {{
        loading
          ? $t('common.loading')
          : failed
            ? $t('home.countdownUnavailable')
            : $t('home.noEvents')
      }}
    </p>
  </section>
</template>

<style scoped>
.countdown-list {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
}
.countdown-event {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 0;
}
.countdown-event + .countdown-event {
  border-top: 1px solid var(--border);
}
.countdown-event:last-child {
  padding-bottom: 2px;
}
.countdown-info {
  min-width: 0;
}
.countdown-info h3 {
  margin: 0 0 6px;
  font-size: 0.95rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.countdown-info time {
  color: var(--muted);
  font-size: 0.78rem;
}
.countdown-days {
  flex-shrink: 0;
  display: grid;
  gap: 3px;
  text-align: right;
  color: var(--primary);
  font-size: 0.8rem;
}
.countdown-days strong {
  font-size: 1.9rem;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
  letter-spacing: -0.04em;
}
.countdown-caption {
  color: var(--muted);
  font-size: 0.75rem;
}
.countdown-today {
  font-size: 1rem;
  font-weight: 650;
}
.is-past {
  color: var(--muted);
}
</style>
