import { describe, expect, it } from 'vitest'
import {
  assignJudgeAsset,
  communicationInteractorName,
  switchCommunicationMode,
  defaultJudgeConfig,
  isDualSource,
  serializeJudgeConfig,
  submissionSources,
  type JudgeConfig,
} from './judge-config'
const source = { text: 'int main() {}\n' },
  id = { fileId: '00000000-0000-4000-8000-000000000001' }
describe('typed judge config', () => {
  it('uses ordinary comparison unless a checker asset is provided', () => {
    expect(serializeJudgeConfig('traditional', {})).toEqual({})
    expect(
      serializeJudgeConfig('output_only', {
        checker: { kind: 'default' },
        participants: 2,
      } as unknown as JudgeConfig),
    ).toEqual({})
    expect(
      serializeJudgeConfig('traditional', {
        checker: { kind: 'testlib', source },
      }),
    ).toEqual({ checker: { kind: 'testlib', source } })
    expect(
      serializeJudgeConfig('traditional', {
        checker: { kind: 'testlib', source: { text: '' } },
      }),
    ).toEqual({ checker: { kind: 'testlib', source: { text: '' } } })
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
    expect(
      serializeJudgeConfig('interactive', { interactor: { text: '' } }),
    ).toEqual({ interactor: { text: '' } })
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
  it('supports ordinary single-run interaction and retains inactive mode files', () => {
    expect(() =>
      serializeJudgeConfig('communication', { interactor: source }),
    ).toThrow('modeRequired')
    expect(
      serializeJudgeConfig('communication', {
        interactor: source,
        communication: { mode: 'single_source' },
      }).communication,
    ).toEqual({ mode: 'single_source' })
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
    ).toEqual({ mode: 'dual_source', harness: id })
    expect(
      serializeJudgeConfig('traditional', {
        interactor: source,
        communication: { mode: 'dual_source' },
      }),
    ).toEqual({})
  })
  it('switches independent interactor assets without changing wrappers or file references', () => {
    const config: JudgeConfig = {
      interactor: source,
      communication: { mode: 'dual_source', main: { prepend: id } },
    }
    switchCommunicationMode(config, 'shared_source')
    expect(config.interactor).toEqual({ text: '' })
    assignJudgeAsset(config, 'interactor', {
      id: id.fileId,
      path: 'different.cpp',
    })
    switchCommunicationMode(config, 'single_source')
    config.interactor = { text: 'single interactor' }
    switchCommunicationMode(config, 'dual_source')
    expect(config.interactor).toEqual(source)
    expect(config.communication?.main).toEqual({ prepend: id })
    switchCommunicationMode(config, 'shared_source')
    expect(config.interactor).toEqual(id)
    const saved = serializeJudgeConfig('communication', config)
    expect(saved.communication?.interactors).toEqual({
      dual_source: source,
      shared_source: id,
      single_source: { text: 'single interactor' },
    })
    expect(
      new Set(
        ['dual_source', 'shared_source', 'single_source'].map((mode) =>
          communicationInteractorName(
            mode as import('./judge-config').CommunicationMode,
          ),
        ),
      ).size,
    ).toBe(3)
  })
  it('assigns source files as checker, header and optional harness without duplicate header names', () => {
    const config: JudgeConfig = {}
    assignJudgeAsset(config, 'checker', { id: id.fileId, path: 'checker.cpp' })
    expect(config.checker).toEqual({ kind: 'testlib', source: id })
    assignJudgeAsset(config, 'header', { id: id.fileId, path: 'include/lib.h' })
    assignJudgeAsset(config, 'header', { id: id.fileId, path: 'other/lib.h' })
    expect(config.headers).toEqual([{ name: 'lib.h', source: id }])
    expect(() =>
      assignJudgeAsset(config, 'header', {
        id: id.fileId,
        path: 'invalid name.h',
      }),
    ).toThrow('headerInvalid')
    assignJudgeAsset(config, 'harness', { id: id.fileId, path: 'harness.cpp' })
    expect(config.communication).toMatchObject({
      mode: 'single_source',
      harness: id,
    })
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

it('preserves the shared-source mode without a harness or second source', () => {
  const config = serializeJudgeConfig('communication', {
    interactor: { text: 'int main() {}' },
    communication: { mode: 'shared_source' },
  })
  expect(config.communication).toEqual({ mode: 'shared_source' })
  expect(
    submissionSources('communication', config, 'int main() {}', ''),
  ).toEqual({ source: 'int main() {}' })
})
