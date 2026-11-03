import type { FileManagerEntry } from '../file-manager/types'
import type { ProblemFileEntry } from './problem-files-api'

function parentPath(value: string) {
  const index = value.lastIndexOf('/')
  return index < 0 ? '' : value.slice(0, index)
}

function baseName(value: string) {
  const index = value.lastIndexOf('/')
  return index < 0 ? value : value.slice(index + 1)
}

export type ProblemDownloadEntry =
  { name: string; fileId: string } | { name: string; directory: true }

export function isProblemDirectoryMarker(file: ProblemFileEntry) {
  return file.path === '.keep' || file.path.endsWith('/.keep')
}

/** Convert the local whole-problem manifest to direct rows for the shared table. */
export function problemFileManagerEntries(
  files: ProblemFileEntry[],
  directory: string,
): FileManagerEntry[] {
  const visibleFiles = files.filter((file) => !isProblemDirectoryMarker(file))
  const directories = new Map<string, string>()
  const remember = (path: string, createdAt: string) => {
    if (!path) return
    const prior = directories.get(path)
    if (!prior || createdAt < prior) directories.set(path, createdAt)
  }
  for (const file of visibleFiles) {
    let parent = parentPath(file.path)
    while (parent) {
      remember(parent, file.createdAt)
      parent = parentPath(parent)
    }
  }
  for (const marker of files.filter(isProblemDirectoryMarker)) {
    for (
      let parent = parentPath(marker.path);
      parent;
      parent = parentPath(parent)
    ) {
      if (!directories.has(parent)) directories.set(parent, marker.createdAt)
    }
  }
  const directoryEntries = [...directories].flatMap(([path, createdAt]) => {
    if (parentPath(path) !== directory) return []
    return [
      {
        id: `dir:${path}`,
        path,
        name: baseName(path),
        kind: 'directory' as const,
        size: 0,
        createdAt,
      },
    ]
  })
  const fileEntries = visibleFiles.flatMap((file) => {
    if (parentPath(file.path) !== directory) return []
    return [
      {
        id: file.id,
        fileId: file.id,
        path: file.path,
        name: baseName(file.path),
        kind: 'file' as const,
        size: file.size,
        createdAt: file.createdAt,
        contentType: file.contentType,
        checksum: file.checksum,
      },
    ]
  })
  return [...directoryEntries, ...fileEntries]
}

export function problemDirectoryExists(
  files: ProblemFileEntry[],
  directory: string,
) {
  if (!directory) return true
  return files.some(
    (file) =>
      file.path === `${directory}/.keep` ||
      file.path.startsWith(`${directory}/`),
  )
}

export function selectedProblemFileRecords(
  files: ProblemFileEntry[],
  selectedIds: string[],
  directEntries: FileManagerEntry[],
) {
  const selected = new Set(selectedIds)
  const directories = directEntries
    .filter((entry) => entry.kind === 'directory' && selected.has(entry.id))
    .map((entry) => entry.path)
  return files
    .filter((file) => !isProblemDirectoryMarker(file))
    .filter(
      (file) =>
        selected.has(file.id) ||
        directories.some((directory) => file.path.startsWith(`${directory}/`)),
    )
    .map((file) => ({ id: file.id, path: file.path, size: file.size }))
}

export function problemPathsForSelection(
  selectedIds: string[],
  entries: FileManagerEntry[],
): string[] {
  const selected = new Set(selectedIds)
  return entries
    .filter((entry) => selected.has(entry.id))
    .map((entry) => entry.path)
}

/** Preserve selected and nested empty directories in problem-file ZIPs. */
export function problemDownloadEntries(
  files: ProblemFileEntry[],
  selectedEntries: FileManagerEntry[],
): ProblemDownloadEntry[] {
  const selectedDirectories = selectedEntries.filter(
    (entry) => entry.kind === 'directory',
  )
  const selectedFileIds = new Set(
    selectedEntries
      .filter((entry) => entry.kind === 'file')
      .map((entry) => entry.fileId ?? entry.id),
  )
  const directoryPaths = new Set(selectedDirectories.map((entry) => entry.path))
  const inSelectedDirectory = (filePath: string) =>
    selectedDirectories.some(
      (directory) =>
        filePath.startsWith(`${directory.path}/`) ||
        filePath === directory.path,
    )

  for (const marker of files.filter(isProblemDirectoryMarker)) {
    const directory = parentPath(marker.path)
    if (directory && inSelectedDirectory(directory))
      directoryPaths.add(directory)
  }

  const directories = [...directoryPaths]
    .sort()
    .map((name) => ({ name, directory: true as const }))
  const fileEntries = files
    .filter((file) => !isProblemDirectoryMarker(file))
    .filter(
      (file) => selectedFileIds.has(file.id) || inSelectedDirectory(file.path),
    )
    .sort((a, b) => a.path.localeCompare(b.path))
    .map((file) => ({ name: file.path, fileId: file.id }))
  return [...directories, ...fileEntries]
}
