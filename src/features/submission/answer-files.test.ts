import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  answerFiles,
  answerForm,
  answersReady,
  importAnswerFiles,
  type AnswerDraft,
} from './answer-files'

const drafts = (): AnswerDraft[] => [
  { name: 'answer1.out', text: 'old first', present: true },
  { name: 'answer2.out', text: '', present: false },
]
async function archive(entries: Record<string, string>) {
  const zip = new JSZip()
  for (const [name, text] of Object.entries(entries)) zip.file(name, text)
  return new File(
    [await zip.generateAsync({ type: 'arraybuffer' })],
    'answers.zip',
  )
}

describe('output-only answer imports', () => {
  it('combines manual answers and multi-file imports without replacing full bytes with previews', async () => {
    const original = drafts()
    const text = '中'.repeat(800) + '\nEND'
    const file = new File([text], 'answer2.out')
    const next = await importAnswerFiles([file], original)
    expect(answersReady(next)).toBe(true)
    expect(next[0].text).toBe('old first')
    expect(
      new TextEncoder().encode(next[1].preview).length,
    ).toBeLessThanOrEqual(1024)
    expect(next[1].preview).not.toContain('�')
    expect(await answerFiles(next)[1].text()).toBe(text)
    expect(await answerFiles(next)[0].text()).toBe('old first')
    expect(original[1].present).toBe(false)
    const form = answerForm({ problemSlug: 'answers' }, answerFiles(next))
    expect(form.getAll('answers')).toHaveLength(2)
    expect(JSON.parse(form.get('metadata') as string)).toEqual({
      problemSlug: 'answers',
    })
  })

  it('overwrites every matching tab from a complete ZIP, including empty files', async () => {
    const zip = await archive({ 'answer1.out': '', 'answer2.out': 'second\n' })
    const next = await importAnswerFiles([zip], drafts())
    expect(answersReady(next)).toBe(true)
    expect(await answerFiles(next)[0].text()).toBe('')
    expect(await answerFiles(next)[1].text()).toBe('second\n')
    expect(next.every((item) => item.file && item.text === '')).toBe(true)
  })

  it('preserves every tab when a ZIP is incomplete, malformed or uses paths', async () => {
    const original = drafts()
    for (const zip of [
      await archive({ 'answer1.out': 'new first' }),
      await archive({ '../answer1.out': 'first', 'answer2.out': 'second' }),
      new File(['invalid archive'], 'answers.zip'),
    ]) {
      await expect(importAnswerFiles([zip], original)).rejects.toThrow(
        /outputAnswers\./,
      )
      expect(original).toEqual(drafts())
    }
  })

  it('rejects duplicate or unrelated files atomically, and requires explicit empty answers', async () => {
    const original = drafts()
    for (const files of [
      [new File(['a'], 'answer1.out'), new File(['b'], 'answer1.out')],
      [new File(['a'], 'answer1.out'), new File(['b'], 'unknown.out')],
    ])
      await expect(importAnswerFiles(files, original)).rejects.toThrow(
        'outputAnswers.invalidNames',
      )
    expect(() => answerFiles(original)).toThrow('outputAnswers.missing')
    original[1].present = true
    expect(await answerFiles(original)[1].text()).toBe('')
  })
})
