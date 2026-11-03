import { describe, expect, it } from 'vitest'
import {
  problemDownloadEntries,
  problemFileManagerEntries,
} from './problem-file-tree'
import type { FileManagerEntry } from '../file-manager/types'
import type { ProblemFileEntry } from './problem-files-api'

const makeFile = (id: string, path: string): ProblemFileEntry => ({
  id,
  path,
  contentType: 'text/plain',
  size: 1,
  checksum: '',
  createdAt: '2026-10-01T12:00:00.000Z',
})

const makeEntry = (
  id: string,
  path: string,
  kind: FileManagerEntry['kind'],
): FileManagerEntry => ({
  id,
  path,
  name: path.split('/').at(-1)!,
  kind,
  ...(kind === 'file' ? { fileId: id } : {}),
  size: kind === 'file' ? 1 : 0,
  createdAt: '2026-10-01T12:00:00.000Z',
})

describe('problem file-manager directory rows', () => {
  it('materializes every ancestor of an empty-folder marker', () => {
    const marker = {
      id: 'marker-id',
      path: 'nested/empty/.keep',
      contentType: 'application/octet-stream',
      size: 0,
      checksum: '',
      createdAt: '2026-10-01T12:00:00.000Z',
    }

    expect(
      problemFileManagerEntries([marker], '').map((entry) => entry.path),
    ).toEqual(['nested'])
    expect(
      problemFileManagerEntries([marker], 'nested').map((entry) => entry.path),
    ).toEqual(['nested/empty'])
    expect(
      problemFileManagerEntries([marker], 'nested/empty').map(
        (entry) => entry.path,
      ),
    ).toEqual([])
  })

  it('downloads selected folders as ZIP entries and preserves nested empty dirs', () => {
    const files = [
      makeFile('nested-file', 'cases/data.in'),
      makeFile('marker-root', 'cases/.keep'),
      makeFile('marker-empty', 'cases/empty/.keep'),
      makeFile('single-file', 'single.txt'),
    ]
    expect(
      problemDownloadEntries(files, [
        makeEntry('dir:cases', 'cases', 'directory'),
      ]),
    ).toEqual([
      { name: 'cases', directory: true },
      { name: 'cases/empty', directory: true },
      { name: 'cases/data.in', fileId: 'nested-file' },
    ])
    expect(
      problemDownloadEntries(files, [
        makeEntry('dir:empty', 'cases/empty', 'directory'),
      ]),
    ).toEqual([{ name: 'cases/empty', directory: true }])
    expect(
      problemDownloadEntries(files, [
        makeEntry('single-file', 'single.txt', 'file'),
      ]),
    ).toEqual([{ name: 'single.txt', fileId: 'single-file' }])
  })
})
