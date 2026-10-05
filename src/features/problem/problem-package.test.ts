import { describe, expect, it } from 'vitest'
import { buildImportPlan } from './problem-package'

const file = (id: string, name: string) => ({ id, name, size: 10 })

describe('problem package import', () => {
  it('洛谷/SYZOJ 平面配对：in+out、in+ans、落单输入', async () => {
    const plan = await buildImportPlan(
      [file('a', 'a.in'), file('b', 'a.out'), file('c', 'b.in'), file('d', 'b.ans'), file('e', 'c.in')],
      async (name) => (name === 'problem.json' ? null : null),
    )
    expect(plan.format).toBe('luogu')
    expect(plan.groups[0].cases).toEqual([
      { inputId: 'a', answerId: 'b' },
      { inputId: 'c', answerId: 'd' },
      { inputId: 'e', answerId: null },
    ])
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
        file('f1', 'cases/1.in'), file('f2', 'cases/1.out'),
        file('f3', 'cases/2.in'), file('f4', 'cases/2.out'),
        file('f5', 'cases/3.in'), file('f6', 'cases/3.ans'),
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
        file('u1', '1.in'), file('u2', '1.out'),
        file('u3', '2.in'), file('u4', '2.out'),
        file('u5', '3.in'), file('u6', '3.out'),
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
})
