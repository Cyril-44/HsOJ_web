import type { LanguageCatalogEntry, ProblemDetail, ProblemLanguage } from './types'
import {
  sourceTemplates,
  type SourceLanguage,
} from '../submission/source-language'

/**
 * 每题钉死的语言列表（openapi ProblemLanguage）与旧语义（python3/go/cpp17）
 * 的统一抽象：语言引用（提交/IDE 请求里的 language 字段）、两级选择
 * （语言 → 版本）、模板回填。
 */

/** 旧语义（题目无 languages 列表时）的可选语言。 */
export const LEGACY_LANGUAGE_REFS: SourceLanguage[] = ['python3', 'go', 'cpp17']

export type LanguageGroup = {
  language: ProblemLanguage['language']
  versions: Array<{ version: string; entry: ProblemLanguage }>
}

/** 题目是否钉死了语言列表（无字段或空数组 = 旧语义）。 */
export function pinnedLanguages(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
): ProblemLanguage[] | null {
  const list = problem?.languages
  return Array.isArray(list) && list.length > 0 ? list : null
}

/** language/version 引用（提交与 IDE 请求的 language 字段）；空 version 用裸 slug。 */
export function languageRefOf(entry: Pick<ProblemLanguage, 'language' | 'version'>): string {
  return entry.version ? `${entry.language}/${entry.version}` : entry.language
}

/** 按引用（'cpp/17' 或旧语义 'cpp17'）在钉死列表中找条目。 */
export function findEntryByRef(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  ref: string,
): ProblemLanguage | undefined {
  const list = pinnedLanguages(problem)
  if (!list) return undefined
  return list.find((entry) => languageRefOf(entry) === ref)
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

/** 编辑器（Monaco/CodeEditor）语言 id。 */
export function editorLanguageId(language: string): string {
  return language === 'python' ? 'python' : language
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

export const BUILTIN_TEMPLATES: Record<string, string> = {
  ...sourceTemplates,
  'cpp/11': sourceTemplates.cpp17,
  'cpp/14': sourceTemplates.cpp17,
  'cpp/17': sourceTemplates.cpp17,
  'cpp/20': sourceTemplates.cpp17,
  'cpp/23': sourceTemplates.cpp17,
  'java/8': JAVA_TEMPLATE,
  'java/11': JAVA_TEMPLATE,
  'java/17': JAVA_TEMPLATE,
  'java/21': JAVA_TEMPLATE,
  'java/25': JAVA_TEMPLATE,
  'pascal/fpc': PASCAL_TEMPLATE,
  'python/3': sourceTemplates.python3,
  go: sourceTemplates.go,
  c: C_TEMPLATE,
}




/** 该语言引用的模板骨架：题目配置优先，缺省回退内置骨架。 */
export function templateFor(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  ref: string,
): string | undefined {
  const entry = findEntryByRef(problem, ref)
  if (entry && entry.template !== undefined) return entry.template
  if (BUILTIN_TEMPLATES[ref] !== undefined) return BUILTIN_TEMPLATES[ref]
  if (LEGACY_LANGUAGE_REFS.includes(ref as SourceLanguage))
    return sourceTemplates[ref as SourceLanguage]
  return undefined
}

/** 上传文件扩展名 → 钉死列表里的语言引用（找不到返回 null）。 */
export function refForFileName(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  name: string,
): string | null {
  const list = pinnedLanguages(problem)
  if (!list) return null
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? ''
  const byExtension: Record<string, string> = {
    cpp: 'cpp', cc: 'cpp', cxx: 'cpp', 'c++': 'cpp', hpp: 'cpp',
    java: 'java',
    pas: 'pascal', pascal: 'pascal',
    py: 'python', pyw: 'python',
    go: 'go',
    c: 'c', h: 'c',
  }
  const language = byExtension[extension]
  if (!language) return null
  const entry = list.find((item) => item.language === language)
  return entry ? languageRefOf(entry) : null
}

/** 列表里第一个条目的引用（语言门禁失败时的回退目标）。 */
export function firstLanguageRef(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
): string | null {
  const list = pinnedLanguages(problem)
  return list && list.length > 0 ? languageRefOf(list[0]) : null
}

/** 当前引用是否在钉死列表内（旧语义恒真）。 */
export function isRefAllowed(
  problem: Pick<ProblemDetail, 'languages'> | null | undefined,
  ref: string,
): boolean {
  const list = pinnedLanguages(problem)
  if (!list) return LEGACY_LANGUAGE_REFS.includes(ref as SourceLanguage)
  return list.some((entry) => languageRefOf(entry) === ref)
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
  { language: 'pascal', version: 'fpc', displayName: 'Free Pascal' },
  { language: 'python', version: '3', displayName: 'Python 3' },
  { language: 'go', version: '', displayName: 'Go' },
  { language: 'c', version: '', displayName: 'C' },
]
