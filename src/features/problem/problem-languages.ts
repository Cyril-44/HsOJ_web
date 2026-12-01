import type {
  LanguageCatalogEntry,
  ProblemDetail,
  ProblemLanguage,
} from './types'

/**
 * 题目明确启用的语言列表：语言引用（提交/IDE 请求里的 language 字段）、两级选择
 * （语言 → 版本）、模板回填。
 */

/** 仅用于新建题目；已有题目的空列表不补默认值。 */
export const DEFAULT_PROBLEM_LANGUAGES: ProblemLanguage[] = [
  { language: 'cpp', version: '14' },
  { language: 'cpp', version: '17' },
  { language: 'cpp', version: '20' },
]

export type LanguageGroup = {
  language: ProblemLanguage['language']
  versions: Array<{ version: string; entry: ProblemLanguage }>
}

/** language/version 引用（提交与 IDE 请求的 language 字段）；空 version 用裸 slug。 */
export function languageRefOf(
  entry: Pick<ProblemLanguage, 'language' | 'version'>,
): string {
  return entry.version ? `${entry.language}/${entry.version}` : entry.language
}

/** 按引用（'cpp/17'、'go'）在题目列表中找条目。 */
export function findEntryByRef(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  ref: string,
): ProblemLanguage | undefined {
  return problem?.languages?.find((entry) => languageRefOf(entry) === ref)
}

/** 第一级选择：去重后的语言（保持题目下发给序）。 */
export function languageGroups(entries: ProblemLanguage[]): LanguageGroup[] {
  const groups = new Map<string, LanguageGroup>()
  for (const entry of entries) {
    let group = groups.get(entry.language)
    if (!group) {
      group = { language: entry.language, versions: [] }
      groups.set(entry.language, group)
    }
    group.versions.push({ version: entry.version, entry })
  }
  return [...groups.values()]
}

/** 显示名（选择器第一级）。 */
export function languageDisplayName(language: string): string {
  const names: Record<string, string> = {
    cpp: 'C++',
    java: 'Java',
    pascal: 'Pascal',
    python: 'Python',
    go: 'Go',
    c: 'C',
  }
  return names[language] ?? language
}

/**
 * 内置模板骨架：题目未单独配置 template 时的回填（提交编辑器/IDE 预填）。
 * 覆盖目录全部语言；java/pascal/c 历史上缺失，这里补齐。
 */
const JAVA_TEMPLATE = `import java.util.*;

public class Main {
    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);

    }
}
`

const PASCAL_TEMPLATE = `var

begin

end.
`

const C_TEMPLATE = `#include <stdio.h>

int main(void) {

    return 0;
}
`

const CPP_TEMPLATE =
  '#include <bits/stdc++.h>\n\nint main() {\n    std::ios::sync_with_stdio(false);\n    \n}\n'
const PYTHON_TEMPLATE =
  'import sys\n\ndef main():\n    pass\n\nif __name__ == "__main__":\n    main()\n'
const GO_TEMPLATE = 'package main\n\nimport "fmt"\n\nfunc main() {\n\t\n}\n'

export const BUILTIN_TEMPLATES: Record<string, string> = {
  'cpp/11': CPP_TEMPLATE,
  'cpp/14': CPP_TEMPLATE,
  'cpp/17': CPP_TEMPLATE,
  'cpp/20': CPP_TEMPLATE,
  'cpp/23': CPP_TEMPLATE,
  'java/8': JAVA_TEMPLATE,
  'java/11': JAVA_TEMPLATE,
  'java/17': JAVA_TEMPLATE,
  'java/21': JAVA_TEMPLATE,
  'java/25': JAVA_TEMPLATE,
  'pascal/fpc': PASCAL_TEMPLATE,
  'python/3': PYTHON_TEMPLATE,
  go: GO_TEMPLATE,
  c: C_TEMPLATE,
}

/** 该语言引用的模板骨架：题目配置优先，缺省回退内置骨架。 */
export function templateFor(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  ref: string,
): string | undefined {
  const entry = findEntryByRef(problem, ref)
  return entry ? (entry.template ?? BUILTIN_TEMPLATES[ref]) : undefined
}

/** 上传文件扩展名 → 钉死列表里的语言引用（找不到返回 null）。 */
export function refForFileName(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  name: string,
): string | null {
  const list = problem?.languages ?? []
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ''
  const byExtension: Record<string, string> = {
    cpp: 'cpp',
    cc: 'cpp',
    cxx: 'cpp',
    'c++': 'cpp',
    hpp: 'cpp',
    java: 'java',
    pas: 'pascal',
    pascal: 'pascal',
    py: 'python',
    pyw: 'python',
    go: 'go',
    c: 'c',
    h: 'c',
  }
  const language = byExtension[extension]
  if (!language) return null
  const entry = list.find((item) => item.language === language)
  return entry ? languageRefOf(entry) : null
}

/** 页面加载时选中题目启用的第一个语言；空列表保持未选择。 */
export function firstLanguageRef(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
): string | null {
  const first = problem?.languages?.[0]
  return first ? languageRefOf(first) : null
}

/** 当前引用必须在题目启用的列表内；空列表不允许任何语言。 */
export function isRefAllowed(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  ref: string,
): boolean {
  return findEntryByRef(problem, ref) !== undefined
}

/**
 * 按用户偏好的语言引用从题目启用列表中选择最佳匹配：
 * 1) 精确匹配；2) 同语言家族匹配（数字版本按距离最近，同距离取较高版本）；3) 无匹配返回 null。
 */
export function resolvePreferredLanguageRef(
  problem:
    | { languages?: Array<Pick<ProblemLanguage, 'language' | 'version'>> }
    | null
    | undefined,
  preferredRef: string | null | undefined,
): string | null {
  const preferred = preferredRef?.trim()
  const entries = problem?.languages
  if (!preferred || !entries?.length) return null

  const exact = entries.find((entry) => languageRefOf(entry) === preferred)
  if (exact) return preferred

  const slashIndex = preferred.indexOf('/')
  const preferredLanguage =
    slashIndex >= 0 ? preferred.slice(0, slashIndex) : preferred
  const preferredVersion = slashIndex >= 0 ? preferred.slice(slashIndex + 1) : ''

  const familyEntries = entries.filter(
    (entry) => entry.language === preferredLanguage,
  )
  if (!familyEntries.length) return null

  if (/^\d+$/.test(preferredVersion)) {
    const preferredNum = Number(preferredVersion)
    let bestEntry: Pick<ProblemLanguage, 'language' | 'version'> | null = null
    let bestDistance = Infinity
    let bestNum = -Infinity

    for (const entry of familyEntries) {
      if (!/^\d+$/.test(entry.version)) continue
      const candidateNum = Number(entry.version)
      const distance = Math.abs(candidateNum - preferredNum)
      if (
        bestEntry === null ||
        distance < bestDistance ||
        (distance === bestDistance && candidateNum > bestNum)
      ) {
        bestEntry = entry
        bestDistance = distance
        bestNum = candidateNum
      }
    }

    if (bestEntry) return languageRefOf(bestEntry)
  }

  return languageRefOf(familyEntries[0]!)
}

/**
 * 内置语言目录（与后端 languages.go 的 languageVersions 表同步）。
 * GET /languages 未上线时作为回退；上线后以后端为准。
 */
export const LANGUAGE_CATALOG: LanguageCatalogEntry[] = [
  { language: 'cpp', version: '11', displayName: 'C++ 11' },
  { language: 'cpp', version: '14', displayName: 'C++ 14' },
  { language: 'cpp', version: '17', displayName: 'C++ 17' },
  { language: 'cpp', version: '20', displayName: 'C++ 20' },
  { language: 'cpp', version: '23', displayName: 'C++ 23' },
  { language: 'java', version: '8', displayName: 'Java 8' },
  { language: 'java', version: '11', displayName: 'Java 11' },
  { language: 'java', version: '17', displayName: 'Java 17' },
  { language: 'java', version: '21', displayName: 'Java 21' },
  { language: 'java', version: '25', displayName: 'Java 25' },
  { language: 'pascal', version: 'fpc', displayName: 'Pascal' },
  { language: 'python', version: '3', displayName: 'Python 3' },
  { language: 'go', version: '', displayName: 'Go' },
  { language: 'c', version: '', displayName: 'C' },
]
