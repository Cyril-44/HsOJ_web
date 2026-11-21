import { inject, ref, type InjectionKey } from 'vue'
import { http, unwrapResponse } from '../../shared/api/http'
import { resourceGeneration } from '../../shared/files/resources'
import type {
  ProblemHistorySection,
  ProblemMetaUpdateRequest,
  ProblemUpdateRequest,
  SectionVersions,
} from './types'

type TestdataChange = { subtaskMode: boolean; groups: unknown[] }
export type EditorChanges = Omit<ProblemUpdateRequest, 'reason'> & {
  metadata?: ProblemMetaUpdateRequest
  testdata?: TestdataChange
}
export type EditorAcknowledgement = {
  version: number
  sectionVersions?: SectionVersions
  revisionId: string
  publishedRevisionId: string
  updatedAt: string
}
export type EditorCapture = {
  changes: EditorChanges
  accept: (ack: EditorAcknowledgement) => void
}
type Provider = (strict: boolean) => EditorCapture | null
const fileRevisionReceipts = new Map<string, Map<number, number>>()
const activeFileWrites = new Map<string, Set<Promise<void>>>()

function activeWritesFor(key: string) {
  return [...(activeFileWrites.get(key) ?? [])]
}

function clearOldFileState() {
  const prefix = `${resourceGeneration.value}:`
  for (const key of fileRevisionReceipts.keys())
    if (!key.startsWith(prefix)) fileRevisionReceipts.delete(key)
  for (const [key, writes] of activeFileWrites)
    if (!key.startsWith(prefix) && writes.size === 0)
      activeFileWrites.delete(key)
}

function rememberFileRevision(key: string, previous: number, commit: number) {
  clearOldFileState()
  if (!Number.isInteger(previous) || previous < 0 || commit !== previous + 1)
    return
  const receipts = fileRevisionReceipts.get(key) ?? new Map<number, number>()
  const existing = receipts.get(previous)
  if (existing !== undefined && existing !== commit) return
  receipts.set(previous, commit)
  fileRevisionReceipts.set(key, receipts)
}

function drainFileRevisions(key: string, version: number) {
  const receipts = fileRevisionReceipts.get(key)
  if (!receipts) return version
  for (const [previous, commit] of receipts)
    if (commit <= version) receipts.delete(previous)
  while (receipts.has(version)) {
    const next = receipts.get(version)!
    receipts.delete(version)
    version = next
  }
  if (!receipts.size) fileRevisionReceipts.delete(key)
  return version
}

/** One queue and revision counter for all modules of one editing session. */
export class ProblemEditorSession {
  readonly version = ref(0)
  readonly sectionVersions = ref<SectionVersions>({})
  readonly saving = ref(false)
  readonly failed = ref(false)
  readonly reload = ref(0)
  private slug = ''
  private epoch = 0
  private queue: Promise<unknown> = Promise.resolve()
  private providers = new Set<Provider>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private attached = false

  reset(slug: string, version: number, sectionVersions: SectionVersions = {}) {
    this.epoch++
    this.attached = true
    this.saving.value = false
    this.slug = slug
    this.version.value = version
    this.sectionVersions.value = { ...sectionVersions }
    for (const section of ['statement', 'config', 'testdata', 'acl'] as const)
      this.sectionVersions.value[section] ??= version
    this.sectionVersions.value.testdata = drainFileRevisions(
      `${resourceGeneration.value}:${slug}`,
      this.sectionVersions.value.testdata ?? version,
    )
    this.reload.value++
    this.queue = Promise.resolve()
    this.failed.value = false
    clearOldFileState()
    clearTimeout(this.timer)
  }

  register(provider: Provider) {
    this.providers.add(provider)
    return () => this.providers.delete(provider)
  }

  schedule() {
    clearTimeout(this.timer)
    if (!this.slug || !this.version.value) return
    this.timer = setTimeout(() => {
      void this.flush('自动保存草稿', false).catch(() => undefined)
    }, 2000)
  }

  private enqueue<T>(
    work: (epoch: number, slug: string) => Promise<T>,
    runDetached?: () => Promise<T>,
    showSaving: () => boolean = () => true,
  ): Promise<T> {
    const epoch = this.epoch,
      slug = this.slug
    const job = this.queue
      .catch(() => undefined)
      .then(async () => {
        if (epoch !== this.epoch || slug !== this.slug) {
          if (runDetached) return runDetached()
          throw new Error('Editor session changed')
        }
        this.drainTestdataVersion(slug)
        const ownsSavingIndicator = showSaving()
        if (ownsSavingIndicator) this.saving.value = true
        try {
          const result = await work(epoch, slug)
          if (epoch === this.epoch) this.failed.value = false
          return result
        } catch (error) {
          if (epoch === this.epoch) this.failed.value = true
          throw error
        } finally {
          if (ownsSavingIndicator && epoch === this.epoch)
            this.saving.value = false
        }
      })
    this.queue = job
    return job
  }

  private async saveCaptured(
    epoch: number,
    slug: string,
    reason: string,
    strict: boolean,
  ) {
    if (epoch === this.epoch) this.drainTestdataVersion(slug)
    const captures: EditorCapture[] = []
    for (const capture of this.providers) {
      try {
        const value = capture(strict)
        if (value) captures.push(value)
      } catch (error) {
        if (strict) throw error
      }
    }
    if (!captures.length) return
    const changes = Object.assign(
      {},
      ...captures.map((capture) => capture.changes),
    ) as EditorChanges
    const expectedRevisions = this.expectedRevisions(changes)
    const ack = await unwrapResponse<EditorAcknowledgement>(
      http.patch(`/problems/${encodeURIComponent(slug)}/editor`, {
        ...changes,
        expectedRevisions,
        reason,
      }),
    )
    if (epoch !== this.epoch) return
    this.version.value = ack.version
    this.acceptVersions(ack)
    for (const capture of captures) capture.accept(ack)
  }

  private drainTestdataVersion(slug: string) {
    this.sectionVersions.value.testdata = drainFileRevisions(
      `${resourceGeneration.value}:${slug}`,
      this.sectionVersions.value.testdata ?? this.version.value,
    )
  }

  private expectedRevisions(changes: EditorChanges, all = false) {
    const expected: Partial<Record<ProblemHistorySection, number>> = {}
    if (all || changes.branches !== undefined)
      expected.statement =
        this.sectionVersions.value.statement ?? this.version.value
    if (
      all ||
      ['typeCode', 'typeConfig', 'timeLimitMs', 'memoryLimitKb'].some(
        (key) => key in changes,
      ) ||
      changes.metadata !== undefined
    )
      expected.config = this.sectionVersions.value.config ?? this.version.value
    if (all || changes.testdata !== undefined)
      expected.testdata =
        this.sectionVersions.value.testdata ?? this.version.value
    return expected
  }

  private acceptVersions(ack: EditorAcknowledgement) {
    if (ack.sectionVersions)
      this.sectionVersions.value = {
        ...this.sectionVersions.value,
        ...ack.sectionVersions,
      }
  }

  flush(reason: string, strict = true) {
    clearTimeout(this.timer)
    if (!strict) {
      const epoch = this.epoch
      const slug = this.slug
      const uploads = activeWritesFor(`${resourceGeneration.value}:${slug}`)
      return Promise.all(uploads).then(() => {
        if (epoch !== this.epoch || slug !== this.slug) return
        return this.enqueue((currentEpoch, currentSlug) =>
          this.saveCaptured(currentEpoch, currentSlug, reason, false),
        )
      })
    }
    return this.enqueue((epoch, slug) =>
      this.saveCaptured(epoch, slug, reason, strict),
    )
  }

  publish(reason: string) {
    clearTimeout(this.timer)
    const uploads = activeWritesFor(`${resourceGeneration.value}:${this.slug}`)
    return this.enqueue(async (epoch, slug) => {
      await Promise.all(uploads)
      await this.saveCaptured(epoch, slug, reason, true)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      const ack = await unwrapResponse<EditorAcknowledgement>(
        http.post(`/problems/${encodeURIComponent(slug)}/publish`, {
          expectedRevisions: this.expectedRevisions({}, true),
          reason,
        }),
      )
      if (epoch === this.epoch) this.version.value = ack.version
      if (epoch === this.epoch) this.acceptVersions(ack)
      return ack
    })
  }

  restoreSection(
    section: ProblemHistorySection,
    revisionId: string,
    expectedRevision: number,
    reason: string,
  ) {
    clearTimeout(this.timer)
    const uploads = activeWritesFor(`${resourceGeneration.value}:${this.slug}`)
    return this.enqueue(async (epoch, slug) => {
      await Promise.all(uploads)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      const ack = await unwrapResponse<EditorAcknowledgement>(
        http.post(
          `/problems/${encodeURIComponent(slug)}/history/${section}/${encodeURIComponent(revisionId)}/restore`,
          { expectedRevision, reason },
        ),
      )
      if (epoch === this.epoch) {
        this.version.value = ack.version
        this.acceptVersions(ack)
      }
      return ack
    })
  }

  fileWrite<T>(
    write: (
      headers: Record<string, string>,
      acknowledge: (version: number) => void,
    ) => Promise<T>,
  ) {
    const uploads = activeWritesFor(`${resourceGeneration.value}:${this.slug}`)
    return this.enqueue(async (epoch, slug) => {
      await Promise.all(uploads)
      this.sectionVersions.value.testdata = drainFileRevisions(
        `${resourceGeneration.value}:${slug}`,
        this.sectionVersions.value.testdata ?? this.version.value,
      )
      await this.saveCaptured(epoch, slug, '保存文件操作前的草稿', false)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      const acknowledge = (version: number) => {
        if (
          epoch === this.epoch &&
          Number.isInteger(version) &&
          version >= (this.sectionVersions.value.testdata ?? this.version.value)
        )
          this.sectionVersions.value.testdata = version
      }
      const testdataVersion =
        this.sectionVersions.value.testdata ?? this.version.value
      return write({ 'If-Match': `"${testdataVersion}"` }, (version) => {
        acknowledge(version)
        this.sectionVersions.value.testdata = version
      })
    })
  }

  /** Capture a revision in the short editor queue, then do the transfer outside it. */
  parallelFileWriteFor<T>(
    targetSlug: string,
    write: (
      headers: Record<string, string>,
      acknowledge: (version: number, previousRevision?: number) => void,
    ) => Promise<T>,
  ) {
    const epoch = this.epoch
    const generation = resourceGeneration.value
    const receiptKey = `${generation}:${targetSlug}`
    let finish!: () => void
    const tracked = new Promise<void>((resolve) => (finish = resolve))
    clearOldFileState()
    const writes = activeFileWrites.get(receiptKey) ?? new Set<Promise<void>>()
    writes.add(tracked)
    activeFileWrites.set(receiptKey, writes)
    const detachedPreflight = async (writeEpoch = epoch) => {
      const snapshot = await unwrapResponse<
        import('./types').ProblemEditorSnapshot
      >(http.get(`/problems/${encodeURIComponent(targetSlug)}/editor`))
      return {
        epoch: writeEpoch,
        version:
          snapshot.sectionVersions?.testdata ??
          snapshot.currentRevision.revisionNo,
        conflict: false,
      }
    }
    const preflight = this.enqueue(
      async (currentEpoch, sessionSlug) => {
        if (!this.attached || sessionSlug !== targetSlug) {
          return detachedPreflight(currentEpoch)
        }
        const expected =
          this.sectionVersions.value.testdata ?? this.version.value
        try {
          await this.saveCaptured(
            currentEpoch,
            sessionSlug,
            '保存文件操作前的草稿',
            false,
          )
        } catch (error) {
          const code = (
            error as { response?: { data?: { error?: { code?: string } } } }
          )?.response?.data?.error?.code
          if (code !== 'revision_conflict') throw error
          this.failed.value = true
          return {
            epoch: currentEpoch,
            version: expected,
            conflict: true,
          }
        }
        if (
          currentEpoch !== this.epoch ||
          !this.attached ||
          this.slug !== targetSlug
        ) {
          return detachedPreflight(currentEpoch)
        }
        return {
          epoch: currentEpoch,
          version: this.sectionVersions.value.testdata ?? this.version.value,
          conflict: false,
        }
      },
      () => detachedPreflight(epoch),
      () => false,
    )
    return preflight.then(
      async ({ epoch: writeEpoch, version, conflict }) => {
        if (conflict && writeEpoch === this.epoch) this.failed.value = true
        const acknowledge = (commit: number, predecessor?: number) => {
          if (resourceGeneration.value !== generation) return
          const previous =
            predecessor ?? (commit === version + 1 ? version : undefined)
          if (previous !== undefined)
            rememberFileRevision(receiptKey, previous, commit)
          if (!Number.isInteger(commit) || commit <= 0) return
          if (previous === undefined || commit !== previous + 1) return
          if (this.attached && this.slug === targetSlug) {
            this.sectionVersions.value.testdata = drainFileRevisions(
              receiptKey,
              this.sectionVersions.value.testdata ?? version,
            )
          }
        }
        try {
          return await write({ 'If-Match': `"${version}"` }, acknowledge)
        } finally {
          writes.delete(tracked)
          if (!writes.size) activeFileWrites.delete(receiptKey)
          finish()
        }
      },
      (error) => {
        writes.delete(tracked)
        if (!writes.size) activeFileWrites.delete(receiptKey)
        finish()
        throw error
      },
    )
  }

  private async waitForParallelWrites(epoch: number) {
    if (epoch !== this.epoch || !this.slug) return
    await Promise.all(
      activeWritesFor(`${resourceGeneration.value}:${this.slug}`),
    )
  }

  async idle() {
    clearTimeout(this.timer)
    const epoch = this.epoch
    await this.queue.catch(() => undefined)
    await this.waitForParallelWrites(epoch)
  }

  dispose() {
    this.epoch++
    this.attached = false
    this.saving.value = false
    clearTimeout(this.timer)
    this.providers.clear()
  }
}

export const editorSessionKey: InjectionKey<ProblemEditorSession> = Symbol(
  'problem-editor-session',
)
export function useProblemEditorSession() {
  const session = inject(editorSessionKey)
  if (!session)
    throw new Error('Problem editor module requires an editing session')
  return session
}
