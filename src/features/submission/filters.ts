import { h } from 'vue'
import { NTag, type SelectRenderTag } from 'naive-ui'
import type { LanguageCatalogEntry } from '../problem/types'
import { languageRefOf } from '../problem/problem-languages'

export const STATUS_FILTERS = [
  'accepted',
  'wrong_answer',
  'time_limit_exceeded',
  'memory_limit_exceeded',
  'output_limit_exceeded',
  'runtime_error',
  'compile_error',
  'system_error',
  'uke',
  'skipped',
  'pending',
  'queued',
  'running',
  'submitted',
] as const

const SHORT_STATUS_LABELS: Record<string, string> = {
  accepted: 'AC',
  wrong_answer: 'WA',
  time_limit_exceeded: 'TLE',
  memory_limit_exceeded: 'MLE',
  output_limit_exceeded: 'OLE',
  runtime_error: 'RE',
  compile_error: 'CE',
  system_error: 'SE',
  uke: 'UKE',
}

export type TranslateFn = (key: string) => string

export function statusFilterOptions(t: TranslateFn) {
  return STATUS_FILTERS.map((value) => ({
    value,
    label: t(`submission.statusOptions.${value}`),
  }))
}

export function statusFilterShortLabel(value: string, t: TranslateFn): string {
  return SHORT_STATUS_LABELS[value] ?? t(`submission.statusOptions.${value}`)
}

export function createStatusTagRenderer(t: TranslateFn): SelectRenderTag {
  return ({ option, handleClose }) =>
    h(
      NTag,
      {
        closable: true,
        size: 'small',
        onClose: (event: MouseEvent) => {
          event.stopPropagation()
          handleClose()
        },
      },
      {
        default: () =>
          statusFilterShortLabel(String(option.value ?? ''), t),
      },
    )
}

export function languageFilterOptions(
  catalog: readonly LanguageCatalogEntry[],
  t: TranslateFn,
) {
  const options = catalog.map((entry) => ({
    value: languageRefOf(entry),
    label: entry.displayName,
  }))
  if (!options.some((option) => option.value === 'output_only')) {
    options.push({ value: 'output_only', label: t('outputAnswers.title') })
  }
  return options
}
