import { describe, expect, it } from 'vitest'
import type { ProblemDetail } from './types'
import {
  findEntryByRef,
  DEFAULT_PROBLEM_LANGUAGES,
  firstLanguageRef,
  isRefAllowed,
  languageGroups,
  languageRefOf,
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

describe('problem language configuration', () => {
  it('新建默认只启用 C++ 14/17/20', () => {
    expect(DEFAULT_PROBLEM_LANGUAGES.map(languageRefOf)).toEqual([
      'cpp/14',
      'cpp/17',
      'cpp/20',
    ])
  })
  it('空、缺失及加载中的列表不提供任何语言或模板', () => {
    for (const problem of [{ languages: [] }, {}, null, undefined]) {
      expect(firstLanguageRef(problem)).toBeNull()
      for (const ref of [
        'cpp/14',
        'cpp/17',
        'python/3',
        'go',
        'cpp17',
        'python3',
      ]) {
        expect(isRefAllowed(problem, ref)).toBe(false)
        expect(templateFor(problem, ref)).toBeUndefined()
      }
      expect(refForFileName(problem, 'main.cpp')).toBeNull()
    }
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
  it('题目模板优先；未启用与未知引用无模板', () => {
    expect(templateFor(pinnedProblem, 'cpp/11')).toBe('TPL11')
    expect(templateFor(pinnedProblem, 'java/8')).toBe('JAVA8')
    expect(templateFor(null, 'cpp17')).toBeUndefined()
    expect(templateFor(null, 'python3')).toBeUndefined()
    expect(templateFor(pinnedProblem, 'cpp/23')).toBeUndefined()
    expect(templateFor(pinnedProblem, 'rust/1')).toBeUndefined()
  })

  it('java/pascal/c 钉死条目无模板时回退内置骨架；题目模板仍优先', () => {
    const bare = {
      languages: [
        { language: 'java' as const, version: '17' },
        { language: 'pascal' as const, version: 'fpc' },
        { language: 'c' as const, version: '' },
      ],
    } as Pick<ProblemDetail, 'languages'>
    expect(templateFor(bare, 'java/17')).toContain('public class Main')
    expect(templateFor(bare, 'pascal/fpc')).toContain('begin')
    expect(templateFor(bare, 'c')).toContain('stdio.h')
    expect(
      templateFor(
        { languages: [{ language: 'java', version: '8', template: 'custom' }] },
        'java/8',
      ),
    ).toBe('custom')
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
    expect(isRefAllowed(null, 'cpp17')).toBe(false)
    expect(isRefAllowed(null, 'java/8')).toBe(false)
    expect(firstLanguageRef(pinnedProblem)).toBe('cpp/11')
    expect(firstLanguageRef(null)).toBeNull()
  })
})
