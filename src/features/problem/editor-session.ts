import { inject, ref, type InjectionKey } from 'vue'
import { http, unwrapResponse } from '../../shared/api/http'
import type { ProblemMetaUpdateRequest, ProblemUpdateRequest } from './types'

type TestdataChange = { subtaskMode: boolean; groups: unknown[] }
export type EditorChanges = Omit<ProblemUpdateRequest, 'reason'> & {
  metadata?: ProblemMetaUpdateRequest
  testdata?: TestdataChange
}
export type EditorAcknowledgement = {
  version: number
  revisionId: string
  publishedRevisionId: string
  updatedAt: string
}
export type EditorCapture = {
  changes: EditorChanges
  accept: (ack: EditorAcknowledgement) => void
}
type Provider = (strict: boolean) => EditorCapture | null

/** One queue and revision counter for all modules of one editing session. */
export class ProblemEditorSession {
  readonly version = ref(0)
  readonly saving = ref(false)
  readonly failed = ref(false)
  readonly reload = ref(0)
  private slug = ''
  private epoch = 0
  private queue: Promise<unknown> = Promise.resolve()
  private providers = new Set<Provider>()
  private timer: ReturnType<typeof setTimeout> | undefined

  reset(slug: string, version: number) {
    this.epoch++
    this.slug = slug
    this.version.value = version
    this.reload.value++
    this.queue = Promise.resolve()
    this.failed.value = false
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
  ): Promise<T> {
    const epoch = this.epoch,
      slug = this.slug
    const job = this.queue
      .catch(() => undefined)
      .then(async () => {
        if (epoch !== this.epoch) throw new Error('Editor session changed')
        this.saving.value = true
        try {
          const result = await work(epoch, slug)
          if (epoch === this.epoch) this.failed.value = false
          return result
        } catch (error) {
          if (epoch === this.epoch) this.failed.value = true
          throw error
        } finally {
          if (epoch === this.epoch) this.saving.value = false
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
    const expectedRevision = this.version.value
    const changes = Object.assign(
      {},
      ...captures.map((capture) => capture.changes),
    ) as EditorChanges
    const ack = await unwrapResponse<EditorAcknowledgement>(
      http.patch(`/problems/${encodeURIComponent(slug)}/editor`, {
        ...changes,
        expectedRevision,
        reason,
      }),
    )
    if (epoch !== this.epoch) return
    this.version.value = ack.version
    for (const capture of captures) capture.accept(ack)
  }

  flush(reason: string, strict = true) {
    clearTimeout(this.timer)
    return this.enqueue((epoch, slug) =>
      this.saveCaptured(epoch, slug, reason, strict),
    )
  }

  publish(reason: string) {
    clearTimeout(this.timer)
    return this.enqueue(async (epoch, slug) => {
      await this.saveCaptured(epoch, slug, reason, true)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      const ack = await unwrapResponse<EditorAcknowledgement>(
        http.post(`/problems/${encodeURIComponent(slug)}/publish`, {
          expectedRevision: this.version.value,
          reason,
        }),
      )
      if (epoch === this.epoch) this.version.value = ack.version
      return ack
    })
  }

  restore(revisionId: string, modules: string[], reason: string) {
    clearTimeout(this.timer)
    return this.enqueue(async (epoch, slug) => {
      if (modules.length) await this.saveCaptured(epoch, slug, reason, true)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      const ack = await unwrapResponse<EditorAcknowledgement>(
        http.post(
          `/problems/${encodeURIComponent(slug)}/history/${encodeURIComponent(revisionId)}/restore`,
          { expectedRevision: this.version.value, modules, reason },
        ),
      )
      if (epoch === this.epoch) this.version.value = ack.version
      return ack
    })
  }

  fileWrite<T>(
    write: (
      headers: Record<string, string>,
      acknowledge: (version: number) => void,
    ) => Promise<T>,
  ) {
    return this.enqueue(async (epoch, slug) => {
      await this.saveCaptured(epoch, slug, '保存文件操作前的草稿', false)
      if (epoch !== this.epoch) throw new Error('Editor session changed')
      const acknowledge = (version: number) => {
        if (
          epoch === this.epoch &&
          Number.isInteger(version) &&
          version >= this.version.value
        )
          this.version.value = version
      }
      return write({ 'If-Match': `"${this.version.value}"` }, acknowledge)
    })
  }

  async idle() {
    clearTimeout(this.timer)
    await this.queue.catch(() => undefined)
  }

  dispose() {
    this.epoch++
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
