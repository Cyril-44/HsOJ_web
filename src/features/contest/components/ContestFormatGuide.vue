<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import IconButton from '../../../shared/components/IconButton.vue'
import type { ContestFormat } from '../types'
import { contestDefaults } from '../rules'
const props = defineProps<{ format: ContestFormat }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const isACM = computed(() => props.format === 'acm')
const best = computed(() =>
  isACM.value ? [0, 0, 50, 50, 100] : [20, 70, 70, 90, 90],
)
const actual = computed(() =>
  props.format === 'csp' ? [20, 70, 40, 90, 60] : best.value,
)
const points = (values: number[]) =>
  values.map((score, i) => `${64 + i * 126},${142 - score}`).join(' ')
const defaults = computed(() => contestDefaults(props.format))
</script>

<template>
  <section
    class="format-guide"
    :aria-label="t('contest.formatHelp')"
  >
    <header>
      <h3>
        {{ t(`contest.format.${format}`) }} · {{ t('contest.formatHelp') }}
      </h3>
      <IconButton @click="emit('close')" />
    </header>
    <p class="guide-summary">
      {{ t(`contest.formatDescription.${format}`) }}
    </p>
    <div class="guide-layout">
      <figure>
        <svg
          class="guide-chart"
          viewBox="0 0 620 180"
          role="img"
          :aria-label="
            t(
              isACM
                ? 'contest.guide.acceptedChart'
                : 'contest.guide.scoreChart',
            )
          "
        >
          <title>
            {{
              t(
                isACM
                  ? 'contest.guide.acceptedChart'
                  : 'contest.guide.scoreChart',
              )
            }}
          </title>
          <path
            d="M54 30v118h526M54 92h526M54 42h526"
            class="chart-grid"
          />
          <text
            x="18"
            y="146"
          >0</text>
          <text
            x="12"
            y="96"
          >{{ isACM ? '1' : '50' }}</text>
          <text
            x="6"
            y="46"
          >{{ isACM ? '2' : '100' }}</text>
          <polyline
            v-if="format === 'csp'"
            :points="points(best)"
            class="chart-best"
          />
          <polyline
            :points="points(actual)"
            class="chart-line"
          />
          <circle
            v-for="(score, index) in actual"
            :key="index"
            :cx="64 + index * 126"
            :cy="142 - score"
            r="4"
            class="chart-dot"
          />
          <text
            x="54"
            y="171"
          >{{ t('contest.guide.firstSubmit') }}</text>
          <text
            x="482"
            y="171"
          >{{ t('contest.guide.lastSubmit') }}</text>
        </svg>
        <figcaption>
          {{ t(`contest.guide.${format}.example`)
          }}<span v-if="format === 'csp'">{{
            t('contest.guide.dashedLine')
          }}</span>
        </figcaption>
      </figure>
      <dl class="guide-facts">
        <div
          v-for="field in ['scoring', 'feedback', 'board']"
          :key="field"
        >
          <dt>{{ t(`contest.guide.${field}`) }}</dt>
          <dd>{{ t(`contest.guide.${format}.${field}`) }}</dd>
        </div>
      </dl>
    </div>
    <p class="guide-footer">
      {{ t('contest.guide.defaults', defaults) }}
      {{ t('contest.privateSubmissionHint') }}
    </p>
  </section>
</template>

<style scoped>
.format-guide {
  margin-top: 10px;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface-muted);
}
.format-guide header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.format-guide h3 {
  margin: 0;
  font-size: 14px;
}
.guide-summary {
  margin: 4px 0 12px;
  font-size: 13px;
  line-height: 1.7;
}
.guide-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 20px;
  align-items: center;
}
.guide-layout figure {
  margin: 0;
  min-width: 0;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--surface);
}
.guide-chart {
  display: block;
  width: 100%;
  height: auto;
}
.guide-chart text {
  fill: var(--muted);
  font-size: 13px;
}
.chart-grid {
  fill: none;
  stroke: var(--border);
  stroke-width: 1;
}
.chart-line {
  fill: none;
  stroke: var(--primary);
  stroke-width: 3;
  stroke-linejoin: round;
}
.chart-best {
  fill: none;
  stroke: var(--muted);
  stroke-width: 2;
  stroke-dasharray: 5 5;
}
.chart-dot {
  fill: var(--surface);
  stroke: var(--primary);
  stroke-width: 2;
}
figcaption {
  padding: 4px 6px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
}
figcaption span {
  display: block;
}
.guide-facts {
  display: grid;
  gap: 12px;
  margin: 0;
}
.guide-facts div {
  display: grid;
  grid-template-columns: 60px minmax(0, 1fr);
  gap: 10px;
  font-size: 12px;
  line-height: 1.7;
}
.guide-facts dt {
  color: var(--primary);
  font-weight: 600;
}
.guide-facts dd {
  margin: 0;
}
.guide-footer {
  border-top: 1px solid var(--border);
  padding-top: 10px;
  margin: 12px 0 0;
  font-size: 12px;
  color: var(--muted);
  line-height: 1.7;
}
@media (max-width: 700px) {
  .guide-layout {
    grid-template-columns: 1fr;
    gap: 12px;
  }
  .format-guide {
    padding: 10px;
  }
}
</style>
