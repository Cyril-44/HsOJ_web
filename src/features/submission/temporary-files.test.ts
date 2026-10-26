import { describe, expect, it } from 'vitest'
import { pairTemporaryFiles, temporaryFilesReady } from './temporary-files'
const file = (name: string, size = 0) => ({ name, size }) as File

describe('temporary testcase assembly', () => {
  it('pairs .in with .out or .ans, preserves empty files and natural order', () => {
    const cases = pairTemporaryFiles(['10.in', '2.ANS', '2.IN', '10.out'].map((name) => file(name)))
    expect(cases.map((item) => item.name)).toEqual(['2', '10'])
    expect(temporaryFilesReady(cases)).toBe(true)
  })
  it('keeps incomplete pairs and replaces one role without changing previous state', () => {
    const previous = pairTemporaryFiles([file('one.in')])
    expect(temporaryFilesReady(previous)).toBe(false)
    const input = file('one.in', 10)
    const result = pairTemporaryFiles([input, file('one.out')], previous)
    expect(result[0]?.input).toBe(input)
    expect(previous[0]?.input?.size).toBe(0)
    expect(previous[0]?.answer).toBeUndefined()
    expect(temporaryFilesReady(result)).toBe(true)
  })
  it('rejects ambiguous answers, paths, unsupported names and aggregate limits atomically', () => {
    const previous = pairTemporaryFiles([file('one.in')])
    for (const files of [
      [file('one.out'), file('one.ans')], [file('../one.in')], [file('a..b.in')], [file('a b.in')], [file('a.txt')],
      [file('a.in', 64 * 1024 * 1024 + 1)],
      Array.from({ length: 501 }, (_, index) => file(`${index}.in`)),
      [file('a.in', 64 * 1024 * 1024), file('a.out', 64 * 1024 * 1024), file('b.in', 1)],
    ]) expect(() => pairTemporaryFiles(files, previous)).toThrow()
    expect(previous).toHaveLength(1)
    expect(previous[0]?.answer).toBeUndefined()
  })
})
