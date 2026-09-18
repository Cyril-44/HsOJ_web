import { describe, expect, it } from 'vitest'
import {
  defaultJudgeConfig,
  isDualSource,
  serializeJudgeConfig,
  submissionSources,
  type JudgeConfig,
} from './judge-config'
const source = { text: 'int main() {}\n' },
  id = { fileId: '00000000-0000-4000-8000-000000000001' }
describe('typed judge config', () => {
  it('serializes checker modes without leaking old source or unknown fields', () => {
    expect(serializeJudgeConfig('traditional', {})).toEqual({})
    expect(
      serializeJudgeConfig('output_only', {
        checker: { kind: 'token', source },
        participants: 2,
      } as unknown as JudgeConfig),
    ).toEqual({ checker: { kind: 'token' } })
    expect(
      serializeJudgeConfig('traditional', {
        checker: { kind: 'testlib', source },
      }),
    ).toEqual({ checker: { kind: 'testlib', source } })
    expect(() =>
      serializeJudgeConfig('traditional', {
        checker: { kind: 'testlib' },
      } as JudgeConfig),
    ).toThrow('assetInvalid')
  })
  it('requires interactor and preserves one asset shape', () => {
    expect(() => serializeJudgeConfig('interactive', {})).toThrow(
      'assetInvalid',
    )
    expect(serializeJudgeConfig('interactive', { interactor: id })).toEqual({
      interactor: id,
    })
    expect(() =>
      serializeJudgeConfig('interactive', {
        interactor: { ...id, ...source },
      } as unknown as JudgeConfig),
    ).toThrow('assetInvalid')
    expect(() =>
      serializeJudgeConfig('interactive', {
        interactor: { fileId: 'invalid' },
      }),
    ).toThrow()
  })
  it('requires a harness only in single-source mode and removes stale fields', () => {
    expect(() =>
      serializeJudgeConfig('communication', { interactor: source }),
    ).toThrow('modeRequired')
    expect(() =>
      serializeJudgeConfig('communication', {
        interactor: source,
        communication: { mode: 'single_source' },
      } as JudgeConfig),
    ).toThrow()
    expect(
      serializeJudgeConfig('communication', {
        interactor: source,
        communication: { mode: 'single_source', harness: id },
      }).communication,
    ).toEqual({ mode: 'single_source', harness: id })
    expect(
      serializeJudgeConfig('communication', {
        interactor: source,
        communication: { mode: 'dual_source', harness: id },
      } as unknown as JudgeConfig).communication,
    ).toEqual({ mode: 'dual_source' })
    expect(
      serializeJudgeConfig('traditional', {
        interactor: source,
        communication: { mode: 'dual_source' },
      }),
    ).toEqual({})
  })
  it('validates plain unique header names and supports either wrapper fragment', () => {
    for (const name of ['../lib.h', 'dir/lib.h', 'dir\\lib.h', 'a..h'])
      expect(() =>
        serializeJudgeConfig('traditional', { headers: [{ name, source }] }),
      ).toThrow('headerInvalid')
    expect(() =>
      serializeJudgeConfig('traditional', {
        headers: [
          { name: 'lib.h', source },
          { name: 'lib.h', source },
        ],
      }),
    ).toThrow('headerInvalid')
    expect(
      serializeJudgeConfig('traditional', {
        headers: [{ name: 'lib.h', source }],
        wrap: { prepend: source },
      }).wrap,
    ).toEqual({ prepend: source })
    expect(
      serializeJudgeConfig('traditional', { wrap: { append: id } }).wrap,
    ).toEqual({ append: id })
    expect(() => serializeJudgeConfig('traditional', { wrap: {} })).toThrow(
      'wrapRequired',
    )
  })
  it('sends partnerSource only for dual communication and validates UTF-8 size', () => {
    const config = defaultJudgeConfig('communication')
    expect(isDualSource('communication', config)).toBe(true)
    expect(
      submissionSources('communication', config, 'main', 'partner'),
    ).toEqual({ source: 'main', partnerSource: 'partner' })
    expect(() =>
      submissionSources('communication', config, 'main', ''),
    ).toThrow('partnerRequired')
    expect(() =>
      submissionSources('communication', config, 'main', '中'.repeat(350000)),
    ).toThrow('partnerRequired')
    expect(
      submissionSources('traditional', config, 'main', 'leftover'),
    ).toEqual({ source: 'main' })
    expect(
      submissionSources(
        'communication',
        { communication: { mode: 'single_source', harness: id } },
        'main',
        'leftover',
      ),
    ).toEqual({ source: 'main' })
  })
})
