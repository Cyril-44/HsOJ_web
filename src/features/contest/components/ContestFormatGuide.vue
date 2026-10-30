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
const runtime = computed(() => props.format === 'csp' || props.format === 'noi')
const examples = computed(() =>
  isACM.value
    ? [
        {
          name: 'Alice',
          value: '3',
          extra: '125 min',
          cells: [
            ['+1', '25 min'],
            ['+', '40 min'],
            ['+', '40 min'],
          ],
        },
        {
          name: 'Bob',
          value: '2',
          extra: '95 min',
          cells: [
            ['+', '30 min'],
            ['+2', '25 min'],
            ['−2', ''],
          ],
        },
        {
          name: 'Carol',
          value: '1',
          extra: '45 min',
          cells: [
            ['+1', '25 min'],
            ['−1', ''],
            ['—', ''],
          ],
        },
      ]
    : runtime.value
      ? [
          {
            name: 'Alice',
            value: '270',
            extra: '836 ms',
            cells: [
              ['100', '224 ms'],
              ['100', '412 ms'],
              ['70', '200 ms'],
            ],
          },
          {
            name: 'Bob',
            value: '240',
            extra: '910 ms',
            cells: [
              ['100', '210 ms'],
              ['80', '350 ms'],
              ['60', '350 ms'],
            ],
          },
          {
            name: 'Carol',
            value: '240',
            extra: '1,040 ms',
            cells: [
              ['100', '300 ms'],
              ['100', '620 ms'],
              ['40', '120 ms'],
            ],
          },
        ]
      : [
          {
            name: 'Alice',
            value: '270',
            extra: '75 min',
            cells: [
              ['100', '20 min'],
              ['100', '25 min'],
              ['70', '30 min'],
            ],
          },
          {
            name: 'Bob',
            value: '240',
            extra: '95 min',
            cells: [
              ['100', '25 min'],
              ['80', '30 min'],
              ['60', '40 min'],
            ],
          },
          {
            name: 'Carol',
            value: '240',
            extra: '110 min',
            cells: [
              ['100', '30 min'],
              ['100', '45 min'],
              ['40', '35 min'],
            ],
          },
        ],
)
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
        <div class="example-heading">
          <strong>{{ t('contest.guide.exampleBoard.title') }}</strong><span>{{
            t(`contest.guide.exampleBoard.${isACM ? 'solved' : 'score'}`)
          }}
            +
            {{
              t(`contest.guide.exampleBoard.${runtime ? 'runtime' : 'penalty'}`)
            }}</span>
        </div>
        <div class="example-scroll">
          <table
            class="example-scoreboard"
            :aria-label="t('contest.guide.exampleBoard.title')"
          >
            <thead>
              <tr>
                <th>#</th>
                <th>{{ t('contest.guide.exampleBoard.player') }}</th>
                <th>
                  {{
                    t(
                      `contest.guide.exampleBoard.${isACM ? 'solved' : 'score'}`,
                    )
                  }}
                </th>
                <th
                  v-for="label in ['A', 'B', 'C']"
                  :key="label"
                >
                  {{ label }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(entry, index) in examples"
                :key="entry.name"
              >
                <td>{{ index + 1 }}</td>
                <th>{{ entry.name }}</th>
                <td class="example-total">
                  <strong>{{ entry.value }}</strong><small>{{ entry.extra }}</small>
                </td>
                <td
                  v-for="(cell, i) in entry.cells"
                  :key="i"
                  :class="{
                    accepted: cell[0] === '100' || cell[0]?.startsWith('+'),
                    wrong: cell[0]?.startsWith('−'),
                  }"
                >
                  <strong>{{ cell[0] }}</strong><small>{{ cell[1] || ' ' }}</small>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <figcaption>{{ t('contest.guide.exampleBoard.hint') }}</figcaption>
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
.example-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 0 12px;
  font-size: 12px;
}
.example-heading span {
  color: var(--primary);
  font-weight: 500;
}
.example-scroll {
  overflow-x: auto;
}
.example-scoreboard {
  width: 100%;
  min-width: 350px;
  border-collapse: collapse;
  text-align: center;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.example-scoreboard th,
.example-scoreboard td {
  padding: 10px 8px;
  border-bottom: 1px solid var(--border);
}
.example-scoreboard thead th {
  color: var(--muted);
  font-weight: 500;
  background: var(--surface-muted);
}
.example-scoreboard tbody th {
  font-weight: 500;
  text-align: left;
}
.example-scoreboard strong,
.example-scoreboard small {
  display: block;
}
.example-scoreboard strong {
  font-size: 15px;
}
.example-scoreboard small {
  margin-top: 4px;
  color: var(--muted);
  font-size: 10px;
  min-height: 12px;
}
.example-scoreboard .accepted {
  background: light-dark(#f0fdf4, #132e25);
  color: light-dark(#15803d, #86efac);
}
.example-scoreboard .wrong {
  color: light-dark(#be123c, #fda4af);
}
.example-scoreboard .example-total {
  color: var(--primary);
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
