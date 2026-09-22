/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'

const __dirname = dirname(fileURLToPath(import.meta.url))

/** 扁平化 locale 键：{ a: { b: 'x' } } → {'a.b'}。 */
function flatten(value: unknown, prefix = ''): Set<string> {
  const keys = new Set<string>()
  for (const [key, item] of Object.entries(value ?? {})) {
    const path = prefix ? `${prefix}.${key}` : key
    if (item && typeof item === 'object') {
      for (const child of flatten(item, path)) keys.add(child)
    } else {
      keys.add(path)
    }
  }
  return keys
}

/** 递归收集源码文件（排除 locale 定义与本测试）。 */
function collectSourceFiles(dir: string): string[] {
  const result: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      if (name === 'locales' || name === 'node_modules') continue
      result.push(...collectSourceFiles(full))
    } else if (/\.(vue|ts)$/.test(name) && !name.endsWith('.test.ts')) {
      result.push(full)
    }
  }
  return result
}

const srcRoot = join(__dirname, '../..')

/** 提取静态 t('key') / $t('key') 引用（\b 覆盖 $t、(t、>t 等前缀）。 */
function collectUsedKeys(): Set<string> {
  const used = new Set<string>()
  const pattern = /\bt\(\s*'([a-zA-Z0-9_.]+)'\s*[,)]/g
  for (const file of collectSourceFiles(srcRoot)) {
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(pattern)) {
      used.add(match[1] ?? '')
    }
  }
  used.delete('')
  return used
}

/** 动态模板引用必须覆盖的前缀（显式维护，防止拼接键静默缺失）。 */
const DYNAMIC_PREFIXES: Array<{ prefix: string; keys: string[] }> = [
  {
    prefix: 'moderation.',
    keys: ['published', 'hidden', 'removed'],
  },
  {
    prefix: 'contest.format.',
    keys: ['fully_open', 'csp', 'noi', 'acm'],
  },
  {
    prefix: 'contest.state.',
    keys: ['upcoming', 'running', 'ended'],
  },
  {
    prefix: 'contest.participation.',
    keys: ['open', 'domain_members', 'invite'],
  },
  {
    prefix: 'contest.scoreBasis.',
    keys: ['best', 'last'],
  },
  {
    prefix: 'profile.tabs.other.',
    keys: ['profile', 'problems', 'discussions', 'contests', 'blogs'],
  },
  {
    prefix: 'verdict.',
    keys: [
      'accepted',
      'wrong_answer',
      'time_limit_exceeded',
      'memory_limit_exceeded',
      'output_limit_exceeded',
      'runtime_error',
      'compile_error',
      'system_error',
      'skipped',
      'pending',
    ],
  },
  {
    prefix: 'domain.notice.',
    keys: ['global', 'team', 'personal'],
  },
  {
    prefix: 'submission.trigger.',
    keys: ['submit', 'rejudge', 'appeal', 'admin'],
  },
  {
    prefix: 'problem.difficultyValue.',
    keys: ['unrated', 'easy', 'medium', 'hard'],
  },
  {
    prefix: 'problem.myStatus.',
    keys: ['solved', 'attempted'],
  },
  {
    prefix: 'users.role.',
    keys: ['moderator', 'admin'],
  },
  {
    prefix: 'apiError.',
    keys: [
      'invalid_input',
      'unauthorized',
      'forbidden',
      'not_found',
      'internal_error',
      'storage_error',
      'rate_limited',
      'request_too_large',
      'reason_required',
      'slug_exists',
      'email_exists',
      'already_registered',
      'invalid_credentials',
      'unknown',
      'draft_conflict',
      'invalid_idempotency_key',
      'idempotency_key_reused',
      'idempotency_in_progress',
      'recaptcha_required',
      'recaptcha_failed',
      'recaptcha_unavailable',
      'recaptcha_unconfigured',
      'judge_unavailable',
      'submission_limit_exceeded',
      'scoreboard_hidden',
      'contest_not_running',
      'not_registered',
      'discussion_locked',
      'join_closed',
      'domain_blacklisted',
      'owner_immovable',
      'rank_insufficient',
      'promotion_requires_super_admin',
      'permission_hierarchy_violation',
      'conflicting_masks',
      'invalid_problem_revision_state',
      'remote_bank_unavailable',
    ],
  },
  {
    prefix: 'apiError.reason.',
    keys: ['pattern', 'length', 'range', 'format'],
  },
]

describe('i18n 引用完整性', () => {
  const zhKeys = flatten(zhCN)
  const enKeys = flatten(enUS)

  it('zh 与 en 键位完全对齐', () => {
    const onlyZh = [...zhKeys].filter((key) => !enKeys.has(key))
    const onlyEn = [...enKeys].filter((key) => !zhKeys.has(key))
    expect({ onlyZh, onlyEn }).toEqual({ onlyZh: [], onlyEn: [] })
  })

  it('所有静态 t()/\'key\' 引用在 zh 与 en 中都有词条', () => {
    const used = collectUsedKeys()
    expect(used.size).toBeGreaterThan(200)
    const missingZh = [...used].filter((key) => !zhKeys.has(key)).sort()
    const missingEn = [...used].filter((key) => !enKeys.has(key)).sort()
    expect({ missingZh, missingEn }).toEqual({ missingZh: [], missingEn: [] })
  })

  it('动态模板引用的前缀键齐全', () => {
    const gaps: string[] = []
    for (const { prefix, keys } of DYNAMIC_PREFIXES) {
      for (const key of keys) {
        const path = `${prefix}${key}`
        if (!zhKeys.has(path) || !enKeys.has(path)) gaps.push(path)
      }
    }
    expect(gaps).toEqual([])
  })
})
