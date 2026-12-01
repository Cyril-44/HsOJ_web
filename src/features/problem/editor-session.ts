import { inject, ref, type InjectionKey } from 'vue'
import { http, unwrapResponse } from '../../shared/api/http'
import { resourceGeneration } from '../../shared/files/resources'
import type {
  ProblemEditorSnapshot,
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
  /** Return true when the server snapshot already contains these exact changes. */
  reconcile?: (snapshot: ProblemEditorSnapshot) => boolean | Promise<boolean>
}
type Provider = (strict: boolean) => EditorCapture | null
type SyncHandler = (snapshot: ProblemEditorSnapshot) => void | Promise<void>
type EditorSyncMessage = {
  sender: string
  generation: number
  slug: string
  version: number
  sectionVersions?: SectionVersions
  sections: ProblemHistorySection[]
  ts?: number
}

const ALL_SECTIONS: readonly ProblemHistorySection[] = [
  'statement',
  'config',
  'testdata',
  'acl',
]
const SYNC_CHANNEL = 'hsoj.problem-editor-sync'
const SYNC_STORAGE_KEY = 'oj.problem-editor-sync'
const SYNC_COOLDOWN_MS = 5_000
export const AUTOSAVE_INTERVAL_MS = 60_000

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

function isRevisionConflict(error: unknown): boolean {
  const shape = error as {
    response?: { status?: number; data?: { error?: { code?: string } } }
  }
  return (
    shape?.response?.status === 409 ||
    shape?.response?.data?.error?.code === 'revision_conflict'
  )
}

function touchedSections(changes: EditorChanges): ProblemHistorySection[] {
  const sections: ProblemHistorySection[] = []
  if (changes.branches !== undefined) sections.push('statement')
  if (
    ['typeCode', 'typeConfig', 'timeLimitMs', 'memoryLimitKb'].some(
      (key) => key in changes,
    ) ||
    changes.metadata !== undefined
  )
    sections.push('config')
  if (changes.testdata !== undefined) sections.push('testdata')
  return sections
}

function snapshotAck(snapshot: ProblemEditorSnapshot): EditorAcknowledgement {
  const version = snapshot.currentRevision.revisionNo
  return {
    version,
    sectionVersions: snapshot.sectionVersions ?? {
      statement: version,
      config: version,
      testdata: version,
      acl: version,
    },
    revisionId: snapshot.currentRevisionId,
    publishedRevisionId: snapshot.publishedRevisionId ?? '',
    updatedAt: snapshot.updatedAt ?? '',
  }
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
  private syncHandlers = new Set<SyncHandler>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private attached = false
  private lastSyncedAt = 0
  private syncInFlight: Promise<ProblemEditorSnapshot | null> | null = null
  private readonly instanceId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  private channel: BroadcastChannel | null = null
  private storageListener: ((event: StorageEvent) => void) | null = null

  reset(slug: string, version: number, sectionVersions: SectionVersions = {}) {
    this.epoch++
    this.attached = true
    this.saving.value = false
    this.slug = slug
    this.version.value = version
    this.sectionVersions.value = { ...sectionVersions }
    for (const section of ALL_SECTIONS)
      this.sectionVersions.value[section] ??= version
    this.sectionVersions.value.testdata = drainFileRevisions(
      `${resourceGeneration.value}:${slug}`,
      this.sectionVersions.value.testdata ?? version,
    )
    this.reload.value++
    this.queue = Promise.resolve()
    this.failed.value = false
    this.lastSyncedAt = Date.now()
    this.syncInFlight = null
    clearOldFileState()
    this.clearSchedule()
    this.attachCrossTabSync()
  }

  register(provider: Provider) {
    this.providers.add(provider)
    return () => this.providers.delete(provider)
  }

  registerSync(handler: SyncHandler) {
    this.syncHandlers.add(handler)
    return () => this.syncHandlers.delete(handler)
  }

  acceptSectionVersion(section: ProblemHistorySection, version: number) {
    if (!Number.isInteger(version) || version <= 0) return
    const current = this.sectionVersions.value[section] ?? 0
    if (version > current) this.sectionVersions.value[section] = version
  }

  broadcastChange(
    sections: readonly ProblemHistorySection[],
    version = this.version.value,
    sectionVersions: SectionVersions = { ...this.sectionVersions.value },
    slug = this.slug,
  ) {
    if (!slug || !sections.length) return
    const message: EditorSyncMessage = {
      sender: this.instanceId,
      generation: resourceGeneration.value,
      slug,
      version,
      sectionVersions,
      sections: [...sections],
      ts: Date.now(),
    }
    try {
      if (this.channel) {
        this.channel.postMessage(message)
      } else if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(message))
      }
    } catch {
      // Cross-tab notification is best-effort and must never fail a save.
    }
  }

  private clearSchedule() {
    if (this.timer !== undefined) {
      clearTimeout(this.timer)
      this.timer = undefined
    }
  }

  /** Schedule one background draft save 1 minute after the first unsaved edit. */
  schedule() {
    if (!this.slug || !this.version.value || this.timer !== undefined) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.flush('自动保存草稿', false).catch(() => undefined)
    }, AUTOSAVE_INTERVAL_MS)
  }

  private attachCrossTabSync() {
    if (
      !this.channel &&
      typeof BroadcastChannel !== 'undefined'
    ) {
      try {
        this.channel = new BroadcastChannel(SYNC_CHANNEL)
        this.channel.onmessage = (event: MessageEvent<EditorSyncMessage>) => {
          this.handleSyncMessage(event.data)
        }
      } catch {
        this.channel = null
      }
    }
    if (
      !this.storageListener &&
      typeof window !== 'undefined' &&
      typeof window.addEventListener === 'function'
    ) {
      this.storageListener = (event: StorageEvent) => {
        if (event.key !== SYNC_STORAGE_KEY || !event.newValue) return
        try {
          this.handleSyncMessage(JSON.parse(event.newValue) as EditorSyncMessage)
        } catch {
          // Ignore malformed storage pings.
        }
      }
      window.addEventListener('storage', this.storageListener)
    }
  }

  private detachCrossTabSync() {
    if (this.channel) {
      this.channel.close()
      this.channel = null
    }
    if (
      this.storageListener &&
      typeof window !== 'undefined' &&
      typeof window.removeEventListener === 'function'
    ) {
      window.removeEventListener('storage', this.storageListener)
      this.storageListener = null
    }
  }

  private handleSyncMessage(message: EditorSyncMessage | null | undefined) {
    if (!message || !this.attached) return
    if (
      message.sender === this.instanceId ||
      message.generation !== resourceGeneration.value ||
      message.slug !== this.slug
    )
      return
    const hasNewerSection = ALL_SECTIONS.some(
      (section) =>
        (message.sectionVersions?.[section] ?? 0) >
        (this.sectionVersions.value[section] ?? 0),
    )
    if (hasNewerSection || message.version > this.version.value) {
      void this.sync(true).catch(() => undefined)
    }
  }

  /**
   * Fetch the latest editor snapshot and apply clean (non-dirty) sections via
   * registered sync handlers without discarding local edits or focus.
   */
  sync(force = false): Promise<ProblemEditorSnapshot | null> {
    if (!this.attached || !this.slug || !this.syncHandlers.size)
      return Promise.resolve(null)
    if (!force && this.saving.value) return Promise.resolve(null)
    if (!force && Date.now() - this.lastSyncedAt < SYNC_COOLDOWN_MS)
      return Promise.resolve(null)
    if (this.syncInFlight) return this.syncInFlight
    const epoch = this.epoch
    const slug = this.slug
    const job = this.fetchSnapshot(slug)
      .then(async (snapshot) => {
        if (!snapshot || epoch !== this.epoch || slug !== this.slug) return null
        await this.applySyncSnapshot(epoch, slug, snapshot)
        return snapshot
      })
      .finally(() => {
        if (this.syncInFlight === job) this.syncInFlight = null
      })
    this.syncInFlight = job
    return job
  }

  private async fetchSnapshot(
    slug: string,
  ): Promise<ProblemEditorSnapshot | null> {
    const snapshot = await unwrapResponse<ProblemEditorSnapshot | undefined>(
      http.get(`/problems/${encodeURIComponent(slug)}/editor`),
    )
    return snapshot && snapshot.currentRevision ? snapshot : null
  }

  private async applySyncSnapshot(
    epoch: number,
    slug: string,
    snapshot: ProblemEditorSnapshot,
  ) {
    if (epoch !== this.epoch || slug !== this.slug || !this.attached) return
    this.lastSyncedAt = Date.now()
    const version = snapshot.currentRevision.revisionNo
    if (Number.isInteger(version) && version > this.version.value)
      this.version.value = version
    for (const handler of [...this.syncHandlers]) {
      if (epoch !== this.epoch || slug !== this.slug) return
      await handler(snapshot)
    }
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
          return await work(epoch, slug)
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
    attempt = 0,
  ): Promise<void> {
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
    if (!captures.length) {
      if (epoch === this.epoch) this.failed.value = false
      return
    }
    const changes = Object.assign(
      {},
      ...captures.map((capture) => capture.changes),
    ) as EditorChanges
    const expectedRevisions = this.expectedRevisions(changes)
    const touched = Object.keys(expectedRevisions) as ProblemHistorySection[]
    try {
      const ack = await unwrapResponse<EditorAcknowledgement>(
        http.patch(`/problems/${encodeURIComponent(slug)}/editor`, {
          ...changes,
          expectedRevisions,
          reason,
        }),
      )
      if (epoch !== this.epoch) return
      this.version.value = ack.version
      const drifted = this.acceptVersions(ack, touched)
      for (const capture of captures) capture.accept(ack)
      this.failed.value = false
      this.lastSyncedAt = Date.now()
      this.broadcastChange(touched, ack.version, ack.sectionVersions, slug)
      if (drifted) void this.sync(true).catch(() => undefined)
    } catch (error) {
      if (
        attempt === 0 &&
        epoch === this.epoch &&
        isRevisionConflict(error) &&
        (this.syncHandlers.size > 0 ||
          captures.some((capture) => Boolean(capture.reconcile)))
      ) {
        const recovered = await this.reconcileConflict(
          epoch,
          slug,
          captures,
          expectedRevisions,
          reason,
          strict,
        )
        if (recovered) return
      }
      if (epoch === this.epoch) this.failed.value = true
      throw error
    }
  }

  private async reconcileConflict(
    epoch: number,
    slug: string,
    captures: readonly EditorCapture[],
    expectedRevisions: Partial<Record<ProblemHistorySection, number>>,
    reason: string,
    strict: boolean,
  ): Promise<boolean> {
    let snapshot: ProblemEditorSnapshot | null = null
    try {
      snapshot = await this.fetchSnapshot(slug)
    } catch {
      return false
    }
    if (!snapshot || epoch !== this.epoch || slug !== this.slug) return false
    await this.applySyncSnapshot(epoch, slug, snapshot)
    const ack = snapshotAck(snapshot)
    const remoteVersions = ack.sectionVersions!

    const reconciled: EditorCapture[] = []
    let hasUnreconciledConflict = false
    let hasPendingUnconflicted = false

    for (const capture of captures) {
      const sections = touchedSections(capture.changes)
      const staleSections = sections.filter(
        (section) =>
          (remoteVersions[section] ?? 0) !== (expectedRevisions[section] ?? 0),
      )
      if (!staleSections.length) {
        hasPendingUnconflicted = true
        continue
      }
      const matchesServer = capture.reconcile
        ? await capture.reconcile(snapshot)
        : false
      if (matchesServer) {
        reconciled.push(capture)
      } else {
        hasUnreconciledConflict = true
      }
    }

    for (const capture of reconciled) {
      const sections = touchedSections(capture.changes)
      this.version.value = Math.max(this.version.value, ack.version)
      this.acceptVersions(ack, sections)
      capture.accept(ack)
    }

    if (hasUnreconciledConflict) return false
    if (!hasPendingUnconflicted) {
      this.failed.value = false
      this.lastSyncedAt = Date.now()
      return true
    }
    await this.saveCaptured(epoch, slug, reason, strict, 1)
    return true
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

  /**
   * Advance only the sections owned by this write so an untouched section never
   * claims a newer server version while still displaying older local content.
   * Returns true if any untouched section moved ahead on the server.
   */
  private acceptVersions(
    ack: EditorAcknowledgement,
    touched: readonly ProblemHistorySection[],
  ): boolean {
    if (!ack.sectionVersions) return false
    const owned = new Set(touched)
    let drifted = false
    for (const section of ALL_SECTIONS) {
      const remote = ack.sectionVersions[section]
      if (!remote) continue
      const local = this.sectionVersions.value[section] ?? 0
      if (owned.has(section)) {
        this.sectionVersions.value[section] = remote
      } else if (remote > local) {
        drifted = true
      }
    }
    return drifted
  }

  flush(reason: string, strict = true) {
    this.clearSchedule()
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
    this.clearSchedule()
    const uploads = activeWritesFor(`${resourceGeneration.value}:${this.slug}`)
    return this.enqueue(async (epoch, slug) => {
      await Promise.all(uploads)
      await this.saveCaptured(epoch, slug, reason, true)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      try {
        const ack = await unwrapResponse<EditorAcknowledgement>(
          http.post(`/problems/${encodeURIComponent(slug)}/publish`, {
            expectedRevisions: this.expectedRevisions({}, true),
            reason,
          }),
        )
        if (epoch === this.epoch) {
          this.version.value = ack.version
          this.acceptVersions(ack, ['statement', 'config', 'testdata'])
          this.failed.value = false
          this.lastSyncedAt = Date.now()
          this.broadcastChange(
            ['statement', 'config', 'testdata'],
            ack.version,
            ack.sectionVersions,
            slug,
          )
        }
        return ack
      } catch (error) {
        if (epoch === this.epoch && isRevisionConflict(error)) {
          await this.sync(true).catch(() => undefined)
        }
        throw error
      }
    })
  }

  restoreSection(
    section: ProblemHistorySection,
    revisionId: string,
    expectedRevision: number,
    reason: string,
    options?: {
      paths?: string[]
      source?: 'before' | 'after'
      replace?: boolean
    },
  ) {
    this.clearSchedule()
    const uploads = activeWritesFor(`${resourceGeneration.value}:${this.slug}`)
    const payload = options?.paths?.length
      ? {
          expectedRevision,
          reason,
          paths: options.paths,
          source: options.source ?? 'after',
          replace: Boolean(options.replace),
        }
      : { expectedRevision, reason }
    return this.enqueue(async (epoch, slug) => {
      await Promise.all(uploads)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      let resolvedExpected = expectedRevision
      if (section === 'testdata') {
        const drained = drainFileRevisions(
          `${resourceGeneration.value}:${slug}`,
          this.sectionVersions.value.testdata ?? expectedRevision,
        )
        this.sectionVersions.value.testdata = drained
        if (options?.paths?.length && drained > resolvedExpected)
          resolvedExpected = drained
      }
      const resolvedPayload =
        options?.paths?.length && resolvedExpected !== expectedRevision
          ? { ...payload, expectedRevision: resolvedExpected }
          : payload
      const ack = await unwrapResponse<EditorAcknowledgement>(
        http.post(
          `/problems/${encodeURIComponent(slug)}/history/${section}/${encodeURIComponent(revisionId)}/restore`,
          resolvedPayload,
        ),
      )
      if (epoch === this.epoch) {
        this.version.value = ack.version
        this.acceptVersions(ack, [section])
        this.lastSyncedAt = Date.now()
        this.broadcastChange([section], ack.version, ack.sectionVersions, slug)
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
        ) {
          this.sectionVersions.value.testdata = version
          this.broadcastChange(
            ['testdata'],
            this.version.value,
            { ...this.sectionVersions.value },
            slug,
          )
        }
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
      const snapshot = await unwrapResponse<ProblemEditorSnapshot>(
        http.get(`/problems/${encodeURIComponent(targetSlug)}/editor`),
      )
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
          if (!isRevisionConflict(error)) throw error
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
            this.broadcastChange(
              ['testdata'],
              this.version.value,
              { ...this.sectionVersions.value },
              targetSlug,
            )
          } else {
            this.broadcastChange(
              ['testdata'],
              this.version.value,
              { testdata: commit },
              targetSlug,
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
    this.clearSchedule()
    const epoch = this.epoch
    await this.queue.catch(() => undefined)
    await this.waitForParallelWrites(epoch)
  }

  dispose() {
    this.epoch++
    this.attached = false
    this.saving.value = false
    this.syncInFlight = null
    this.clearSchedule()
    this.providers.clear()
    this.syncHandlers.clear()
    this.detachCrossTabSync()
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
