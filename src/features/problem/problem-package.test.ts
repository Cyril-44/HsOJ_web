import { describe, expect, it } from 'vitest'
import { __testing, buildImportPlan, packageMetadataLoader } from './problem-package'

const file = (id: string, name: string) => ({ id, name, size: 10 })

describe('problem package import', () => {
  it('只在选中目录探测配置，不借用根目录或其他目录的同名文件', async () => {
    const selected = [file('in', 'A/1.in'), file('ans', 'A/1.ans')]
    const rows = [{ id: 'b', path: 'B/problem.json' }, { id: 'root', path: 'problem.json' }]
    const loader = packageMetadataLoader(selected, rows, async (id) => id)
    expect(await loader('problem.json')).toBeNull()
    expect(await loader('B/problem.json')).toBeNull()
    rows.push({ id: 'a', path: 'A/problem.json' })
    expect(await packageMetadataLoader(selected, rows, async (id) => id)('problem.json')).toBe('a')
  })

  it('洛谷/SYZOJ 平面配对：in+out、in+ans、落单输入', async () => {
    const plan = await buildImportPlan(
      [
        file('a', 'a.in'),
        file('b', 'a.out'),
        file('c', 'b.in'),
        file('d', 'b.ans'),
        file('e', 'c.in'),
      ],
      async () => null,
    )
    expect(plan.format).toBe('luogu')
    expect(plan.warnings).toEqual([])
    expect(plan.groups[0].cases).toEqual([
      { inputId: 'a', answerId: 'b' },
      { inputId: 'c', answerId: 'd' },
      { inputId: 'e', answerId: null },
    ])
  })

  it('通用配对按目录隔离，多子目录同名文件不覆盖也不跨目录错配', () => {
    const { cases } = __testing.pairFiles([
      file('s2-ans', 'sub2/1.ans'),
      file('s1-in', 'sub1/1.in'),
      file('s1-ans', 'sub1/1.ans'),
      file('s2-in', 'sub2/1.in'),
      file('a-in', 'only-in/2.in'),
      file('b-ans', 'only-ans/2.ans'),
    ])
    expect(cases).toEqual([
      { inputId: 'a-in', answerId: null },
      { inputId: 's1-in', answerId: 's1-ans' },
      { inputId: 's2-in', answerId: 's2-ans' },
    ])
  })

  it('洛谷经典 config.yml：40/60 子任务分值（均分与单点总分写法均准确累加）', async () => {
    const yaml = [
      '1.in:',
      '  timeLimit: 1000',
      '  memoryLimit: 256000',
      '  score: 20',
      '  subtaskId: 1',
      '2.in:',
      '  timeLimit: 1000',
      '  memoryLimit: 256000',
      '  score: 20',
      '  subtaskId: 1',
      '3.in:',
      '  timeLimit: 2000',
      '  memoryLimit: 512000',
      '  score: 60',
      '  subtaskId: 2',
      '4.in:',
      '  timeLimit: 2000',
      '  memoryLimit: 512000',
      '  score: 0',
      '  subtaskId: 2',
    ].join('\n')
    const plan = await buildImportPlan(
      [
        file('c1', '1.in'),
        file('a1', '1.ans'),
        file('c2', '2.in'),
        file('a2', '2.ans'),
        file('c3', '3.in'),
        file('a3', '3.out'),
        file('c4', '4.in'),
        file('a4', '4.out'),
      ],
      async (name) => (name === 'config.yml' ? yaml : null),
    )
    expect(plan.format).toBe('luogu')
    expect(plan.warnings).toEqual([])
    expect(plan.groups).toEqual([
      {
        name: 'Subtask 1',
        score: 40,
        scoringType: 'group_min',
        timeLimitMs: 1000,
        memoryLimitKb: 256000,
        cases: [
          { inputId: 'c1', answerId: 'a1' },
          { inputId: 'c2', answerId: 'a2' },
        ],
      },
      {
        name: 'Subtask 2',
        score: 60,
        scoringType: 'group_min',
        timeLimitMs: 2000,
        memoryLimitKb: 512000,
        cases: [
          { inputId: 'c3', answerId: 'a3' },
          { inputId: 'c4', answerId: 'a4' },
        ],
      },
    ])
  })

  it('洛谷/Hydro subtasks 风格 config.yml：保留 40/60 组、依赖与时空限制，不被 problem.yaml 覆盖', async () => {
    const configYml = [
      'type: default',
      'time: 1s',
      'memory: 256m',
      'subtasks:',
      '  - id: 1',
      '    score: 40',
      '    type: min',
      '    cases:',
      '      - input: sub1/1.in',
      '        output: sub1/1.out',
      '  - id: 2',
      '    score: 60',
      '    type: min',
      '    if: [1]',
      '    time: 2.5s',
      '    memory: 512m',
      '    cases:',
      '      - input: sub2/1.in',
      '        output: sub2/1.ans',
    ].join('\n')
    const problemYaml = 'time: 3s\nmemory: 512m\n'
    const plan = await buildImportPlan(
      [
        file('i1', 'sub1/1.in'),
        file('o1', 'sub1/1.out'),
        file('i2', 'sub2/1.in'),
        file('o2', 'sub2/1.ans'),
        file('cfg', 'config.yml'),
      ],
      async (name) => {
        if (name === 'config.yml') return configYml
        if (name === 'problem.yaml') return problemYaml
        return null
      },
    )
    expect(plan.format).toBe('hydro')
    expect(plan.warnings).toEqual([])
    expect(plan.timeLimitMs).toBe(1000)
    expect(plan.memoryLimitKb).toBe(262144)
    expect(plan.groups).toEqual([
      {
        name: 'Subtask 1',
        score: 40,
        scoringType: 'group_min',
        cases: [{ inputId: 'i1', answerId: 'o1' }],
      },
      {
        name: 'Subtask 2',
        score: 60,
        scoringType: 'group_min',
        timeLimitMs: 2500,
        memoryLimitKb: 524288,
        dependencyGroupNames: ['Subtask 1'],
        cases: [{ inputId: 'i2', answerId: 'o2' }],
      },
    ])
  })

  it('无 subtaskId 但分值不等（40/60）时按分值拆组保真并给出提示', async () => {
    const yaml = [
      '1.in:',
      '  score: 40',
      '2.in:',
      '  score: 60',
    ].join('\n')
    const plan = await buildImportPlan(
      [file('i1', '1.in'), file('o1', '1.out'), file('i2', '2.in'), file('o2', '2.out')],
      async (name) => (name === 'config.yaml' ? yaml : null),
    )
    expect(plan.groups.map((g) => ({ name: g.name, score: g.score, scoringType: g.scoringType }))).toEqual([
      { name: 'Group 1', score: 40, scoringType: 'sum' },
      { name: 'Group 2', score: 60, scoringType: 'sum' },
    ])
    expect(plan.warnings.some((w) => w.includes('未设置 subtaskId'))).toBe(true)
  })

  it('config.yml 异常场景（Tab 缩进、缺失文件、未覆盖测试点、isPretest、组内不同时空）均产出清晰 warnings', async () => {
    const tabPlan = await buildImportPlan(
      [file('i1', '1.in'), file('o1', '1.out')],
      async (name) => (name === 'config.yml' ? '1.in:\n\tscore: 100\n' : null),
    )
    expect(tabPlan.groups).toHaveLength(1)
    expect(tabPlan.groups[0].cases).toEqual([{ inputId: 'i1', answerId: 'o1' }])
    expect(tabPlan.warnings[0]).toContain('Tab')

    const partialYaml = [
      '1.in:',
      '  subtaskId: 1',
      '  score: 40',
      '  timeLimit: 1000',
      '  isPretest: true',
      '2.in:',
      '  subtaskId: 1',
      '  score: 60',
      '  timeLimit: 2500',
      'missing.in:',
      '  subtaskId: 1',
      '  score: 10',
    ].join('\n')
    const richPlan = await buildImportPlan(
      [
        file('i1', '1.in'),
        file('o1', '1.out'),
        file('i2', '2.in'),
        file('o2', '2.out'),
        file('i3', '3.in'),
        file('o3', '3.out'),
      ],
      async (name) => (name === 'config.yml' ? partialYaml : null),
    )
    expect(richPlan.groups).toHaveLength(2)
    expect(richPlan.groups[0].score).toBe(100)
    expect(richPlan.groups[0].timeLimitMs).toBe(2500)
    expect(richPlan.groups[1].cases).toEqual([{ inputId: 'i3', answerId: 'o3' }])
    expect(richPlan.warnings.some((w) => w.includes('missing.in'))).toBe(true)
    expect(richPlan.warnings.some((w) => w.includes('isPretest'))).toBe(true)
    expect(richPlan.warnings.some((w) => w.includes('最大值 2500 ms'))).toBe(true)
    expect(richPlan.warnings.some((w) => w.includes('兜底分组'))).toBe(true)
  })

  it('LOJ problem.json：subtasks 分组与计分', async () => {
    const meta = {
      subtasks: [
        { score: 30, cases: ['cases/1.in', 'cases/2.in'] },
        { score: 70, cases: ['cases/3.in'] },
      ],
      time: 1,
      memory: 256,
    }
    const plan = await buildImportPlan(
      [
        file('f1', 'cases/1.in'),
        file('f2', 'cases/1.out'),
        file('f3', 'cases/2.in'),
        file('f4', 'cases/2.out'),
        file('f5', 'cases/3.in'),
        file('f6', 'cases/3.ans'),
      ],
      async (name) => (name === 'problem.json' ? JSON.stringify(meta) : null),
    )
    expect(plan.format).toBe('loj')
    expect(plan.groups).toHaveLength(2)
    expect(plan.groups[0].score).toBe(30)
    expect(plan.groups[0].cases).toHaveLength(2)
    expect(plan.groups[1].cases[0].answerId).toBe('f6')
    expect(plan.timeLimitMs).toBe(1000)
    expect(plan.memoryLimitKb).toBe(262144)
  })

  it('UOJ problem.conf：n_subtasks + 隶属关系', async () => {
    const conf = [
      'n_tests = 3',
      'n_subtasks = 2',
      'subtask_score_1 = 30',
      'subtask_score_2 = 70',
      'in_subtask_1 = 1',
      'in_subtask_2 = 1',
      'in_subtask_3 = 2',
    ].join('\n')
    const plan = await buildImportPlan(
      [
        file('u1', '1.in'),
        file('u2', '1.out'),
        file('u3', '2.in'),
        file('u4', '2.out'),
        file('u5', '3.in'),
        file('u6', '3.out'),
      ],
      async (name) => (name === 'problem.conf' ? conf : null),
    )
    expect(plan.format).toBe('uoj')
    expect(plan.groups).toHaveLength(2)
    expect(plan.groups[0].score).toBe(30)
    expect(plan.groups[0].cases.map((c) => c.inputId)).toEqual(['u1', 'u3'])
    expect(plan.groups[1].cases.map((c) => c.inputId)).toEqual(['u5'])
  })

  it('Hydro problem.yaml：提示时间/内存，配对生成', async () => {
    const yaml = 'time: 2.5s\nmemory: 512m\n'
    const plan = await buildImportPlan(
      [file('h1', 'a.in'), file('h2', 'a.out')],
      async (name) => (name === 'problem.yaml' ? yaml : null),
    )
    expect(plan.format).toBe('hydro')
    expect(plan.timeLimitMs).toBe(2500)
    expect(plan.memoryLimitKb).toBe(524288)
    expect(plan.groups[0].cases).toEqual([{ inputId: 'h1', answerId: 'h2' }])
  })

  it('LOJ problem.json：路径缺失不跨目录偷换，重名未指定路径拒绝错配，未分组用例保留答案文件', async () => {
    const meta = {
      subtasks: [
        { score: 50, cases: ['missing/1.in'] },
        { score: 50, cases: ['dup.in'] },
      ],
    }
    const plan = await buildImportPlan(
      [
        file('a1', 'other/1.in'),
        file('a2', 'other/1.out'),
        file('d1', 'dir1/dup.in'),
        file('d1o', 'dir1/dup.out'),
        file('d2', 'dir2/dup.in'),
        file('d2o', 'dir2/dup.ans'),
        file('u1', 'extra/5.in'),
        file('u2', 'extra/5.out'),
      ],
      async (name) => (name === 'problem.json' ? JSON.stringify(meta) : null),
    )
    expect(plan.format).toBe('loj')
    // Neither scored subtask matched, so all 4 pairs fall into the unscored fallback group WITH their answers intact.
    expect(plan.groups).toHaveLength(1)
    expect(plan.groups[0].name).toBe('')
    expect(plan.groups[0].score).toBeNull()
    expect(plan.groups[0].cases).toEqual([
      { inputId: 'd1', answerId: 'd1o' },
      { inputId: 'd2', answerId: 'd2o' },
      { inputId: 'u1', answerId: 'u2' },
      { inputId: 'a1', answerId: 'a2' },
    ])
    expect(plan.warnings.some((w) => w.includes('missing/1.in'))).toBe(true)
    expect(plan.warnings.some((w) => w.includes('dup.in') && w.includes('多个目录'))).toBe(true)
    expect(plan.warnings.some((w) => w.includes('未在 problem.json 中分组'))).toBe(true)
  })

  it('洛谷 config.yml：部分设置 subtaskId 时，未设置 ID 的测试点按分值/时空保真拆组（不均分不丢限制）', async () => {
    const yaml = [
      'timeLimit: 1500',
      'memoryLimit: 131072',
      '1.in:',
      '  subtaskId: 1',
      '  score: 60',
      '2.in:',
      '  score: 10',
      '  timeLimit: 500',
      '  memoryLimit: 65536',
      '3.in:',
      '  score: 30',
      '  timeLimit: 2000',
      '  memoryLimit: 262144',
    ].join('\n')
    const plan = await buildImportPlan(
      [
        file('i1', '1.in'),
        file('o1', '1.out'),
        file('i2', '2.in'),
        file('o2', '2.out'),
        file('i3', '3.in'),
        file('o3', '3.out'),
      ],
      async (name) => (name === 'config.yml' ? yaml : null),
    )
    expect(plan.format).toBe('luogu')
    expect(plan.timeLimitMs).toBe(1500)
    expect(plan.memoryLimitKb).toBe(131072)
    expect(plan.groups).toHaveLength(3)
    expect(plan.groups[0]).toMatchObject({
      name: 'Subtask 1',
      score: 60,
      scoringType: 'group_min',
    })
    expect(plan.groups[1]).toMatchObject({
      name: 'Subtask 2',
      score: 10,
      scoringType: 'sum',
      timeLimitMs: 500,
      memoryLimitKb: 65536,
    })
    expect(plan.groups[2]).toMatchObject({
      name: 'Subtask 3',
      score: 30,
      scoringType: 'sum',
      timeLimitMs: 2000,
      memoryLimitKb: 262144,
    })
    expect(plan.warnings.some((w) => w.includes('保真拆分'))).toBe(true)
  })
})
