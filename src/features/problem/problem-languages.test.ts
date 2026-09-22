import { describe, expect, it } from 'vitest'
import type { ProblemDetail } from './types'
import {
  findEntryByRef,
  firstLanguageRef,
  isRefAllowed,
  languageGroups,
  languageRefOf,
  pinnedLanguages,
  refForFileName,
  templateFor,
} from './problem-languages'

const pinnedProblem = {
  languages: [
    { language: 'cpp', version: '11', options: '-O2', template: 'TPL11' },
    { language: 'cpp', version: '17', options: '-O2', template: 'TPL17' },
    { language: 'java', version: '8', template: 'JAVA8' },
    { language: 'go', version: '' },
  ],
} as Pick<ProblemDetail, 'languages'>

describe('pinnedLanguages', () => {
  it('空/缺失列表 = 旧语义（null）', () => {
    expect(pinnedLanguages({ languages: [] })).toBeNull()
    expect(pinnedLanguages({})).toBeNull()
    expect(pinnedLanguages(null)).toBeNull()
    expect(pinnedLanguages(pinnedProblem)).toEqual(pinnedProblem.languages)
  })
})

describe('languageRefOf / findEntryByRef', () => {
  it('引用 = language/version；空 version 用裸 slug', () => {
    expect(languageRefOf({ language: 'cpp', version: '17' })).toBe('cpp/17')
    expect(languageRefOf({ language: 'go', version: '' })).toBe('go')
  })

  it('按引用精确查找条目', () => {
    expect(findEntryByRef(pinnedProblem, 'cpp/17')?.template).toBe('TPL17')
    expect(findEntryByRef(pinnedProblem, 'go')).toBeDefined()
    expect(findEntryByRef(pinnedProblem, 'cpp/23')).toBeUndefined()
    expect(findEntryByRef(null, 'cpp17')).toBeUndefined()
  })
})

describe('languageGroups', () => {
  it('第一级去重语言并保持下发顺序，版本保持组内顺序', () => {
    const groups = languageGroups(pinnedProblem.languages!)
    expect(groups.map((g) => g.language)).toEqual(['cpp', 'java', 'go'])
    expect(groups[0].versions.map((v) => v.version)).toEqual(['11', '17'])
  })
})

describe('templateFor', () => {
  it('钉死条目取其模板；旧语义回退内置模板；未知引用无模板', () => {
    expect(templateFor(pinnedProblem, 'cpp/11')).toBe('TPL11')
    expect(templateFor(pinnedProblem, 'java/8')).toBe('JAVA8')
    expect(templateFor(null, 'cpp17')).toBeTruthy()
    expect(templateFor(null, 'python3')).toBeTruthy()
    expect(templateFor(pinnedProblem, 'cpp/23')).toBeUndefined()
  })
})

describe('refForFileName', () => {
  it('扩展名映射到钉死列表内第一个匹配语言', () => {
    expect(refForFileName(pinnedProblem, 'Main.cpp')).toBe('cpp/11')
    expect(refForFileName(pinnedProblem, 'Sol.java')).toBe('java/8')
    expect(refForFileName(pinnedProblem, 'sol.py')).toBeNull() // 列表无 python
    expect(refForFileName(null, 'Main.cpp')).toBeNull()
  })
})

describe('isRefAllowed / firstLanguageRef', () => {
  it('门禁判定与回退目标', () => {
    expect(isRefAllowed(pinnedProblem, 'cpp/17')).toBe(true)
    expect(isRefAllowed(pinnedProblem, 'cpp17')).toBe(false)
    expect(isRefAllowed(null, 'cpp17')).toBe(true)
    expect(isRefAllowed(null, 'java/8')).toBe(false)
    expect(firstLanguageRef(pinnedProblem)).toBe('cpp/11')
    expect(firstLanguageRef(null)).toBeNull()
  })
})
