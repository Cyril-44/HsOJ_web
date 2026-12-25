import {
  apiBaseUrl,
  createIdempotencyKey,
  getValidAccessToken,
  http,
  refreshAccessToken,
  unwrapResponse,
} from '../../shared/api/http'
import { resolveRecaptchaHeaders } from '../../shared/api/recaptcha'
import { SubmissionEventDecoder } from '../submission/live'

export type Page<T> = {
  items: T[]
  total: number
  page: number
  pageSize: number
}
export type Paste = {
  id: string
  ownerId: string
  version: number
  body: string
  isPublic: boolean
  reason?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
  deletedBy?: string | null
}
export type Message = {
  id: string
  conversationId: string
  sequence: number
  senderId: string
  clientId: string
  body: string
  createdAt: string
}
export type Conversation = {
  id: string
  peerId: string
  peerName: string
  preview: string
  lastSequence: number
  updatedAt: string
}
export type JoinRequest = {
  id: string
  userId: string
  displayName: string
  status: string
  message?: string
  createdAt: string
}
export type TeamInvitation = {
  id: string
  teamId: string
  teamName: string
  version: number
  enabled: boolean
  uses: number
  maxUses: number
  expiresAt: string
  createdAt: string
}

export const pasteApi = {
  list: (params: { scope: string; q?: string; page: number }) =>
    unwrapResponse<Page<Paste>>(http.get('/pastes', { params })),
  detail: (id: string, version?: number) =>
    unwrapResponse<Paste>(
      http.get(`/pastes/${id}${version ? `/history/${version}` : ''}`),
    ),
  history: (id: string, page: number) =>
    unwrapResponse<Page<Paste>>(
      http.get(`/pastes/${id}/history`, { params: { page } }),
    ),
  save: (
    id: string | undefined,
    data: {
      expectedVersion: number
      body?: string
      isPublic?: boolean
      restoreVersion?: number
    },
  ) =>
    unwrapResponse<Paste>(
      id ? http.patch(`/pastes/${id}`, data) : http.post('/pastes', data),
    ),
  delete: (id: string, data: { expectedVersion: number; reason: string }) =>
    unwrapResponse<Paste>(http.delete(`/pastes/${id}`, { data })),
}
export const chatApi = {
  withPeer: (id: string) =>
    unwrapResponse<Conversation | null>(
      http.get(`/chat/conversations/with/${encodeURIComponent(id)}`),
    ),
  conversations: (page = 1) =>
    unwrapResponse<Page<Conversation>>(
      http.get('/chat/conversations', { params: { page } }),
    ),
  messages: (
    id: string,
    before = 0,
    q = '',
    pageSize?: number,
    signal?: AbortSignal,
  ) =>
    unwrapResponse<{ items: Message[]; nextBefore: number }>(
      http.get(`/chat/conversations/${id}/messages`, {
        params: { before, q, ...(pageSize ? { pageSize } : {}) },
        signal,
      }),
    ),
  send: (recipientId: string, body: string, clientId: string) =>
    unwrapResponse<Message>(
      http.post(
        '/chat/messages',
        { recipientId, body, clientId },
        { headers: { 'Idempotency-Key': clientId } },
      ),
    ),
  messageKey: createIdempotencyKey,
}
export const admissionApi = {
  requests: (id: string, page = 1, status = 'pending') =>
    unwrapResponse<Page<JoinRequest>>(
      http.get(`/teams/${id}/join-requests`, { params: { page, status } }),
    ),
  decide: (team: string, request: string, decision: string) =>
    http.post(`/teams/${team}/join-requests/${request}/decision`, {
      decision,
      reason: decision,
    }),
  invitations: (id: string, page = 1) =>
    unwrapResponse<Page<TeamInvitation>>(
      http.get(`/teams/${id}/invitations`, { params: { page } }),
    ),
  saveInvitation: (
    team: string,
    value: {
      id?: string
      version?: number
      enabled: boolean
      maxUses: number
      expiresAt: string
    },
  ) =>
    unwrapResponse<TeamInvitation>(
      value.id
        ? http.patch(`/teams/${team}/invitations/${value.id}`, {
            expectedVersion: value.version,
            enabled: value.enabled,
            maxUses: value.maxUses,
            expiresAt: value.expiresAt,
          })
        : http.post(`/teams/${team}/invitations`, {
            enabled: value.enabled,
            maxUses: value.maxUses,
            expiresAt: value.expiresAt,
          }),
    ),
  invitation: (id: string) =>
    unwrapResponse<TeamInvitation>(http.get(`/teams/invitations/${id}`)),
  accept: (id: string) =>
    unwrapResponse<{ teamId: string }>(
      http.post(`/teams/invitations/${id}/accept`, {}),
    ),
}

// Notifications only invalidate server-backed views. Every reconnect requests
// SQL history again, so disconnected delivery never becomes missing messages.
export async function listenChat(
  signal: AbortSignal,
  changed: () => void,
  connection: (online: boolean) => void,
  notice: (value: {
    conversationId: string
    sequence: number
  }) => void = () => {},
  presence?: { peerId: string; update: (onlinePeerIds: string[]) => void },
) {
  const query = presence?.peerId
    ? `?peerId=${encodeURIComponent(presence.peerId)}`
    : ''
  let delay = 500
  let refreshed = false
  let captchaRetried = false
  while (!signal.aborted) {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    try {
      const token = await getValidAccessToken()
      const { headers: captcha } = captchaRetried
        ? await resolveRecaptchaHeaders('/chat/events', 'GET', true)
        : await resolveRecaptchaHeaders('/chat/events', 'GET')
      const response = await fetch(`${apiBaseUrl}/chat/events${query}`, {
        signal,
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token ?? ''}`,
          Accept: 'text/event-stream',
          ...captcha,
        },
      })
      if (response.status === 401 && token && !refreshed) {
        await response.body?.cancel()
        await refreshAccessToken(token)
        refreshed = true
        continue
      }
      if (response.status === 403 && !captchaRetried) {
        await response.body?.cancel()
        captchaRetried = true
        continue
      }
      if (
        !response.ok ||
        !response.body ||
        !response.headers.get('content-type')?.includes('text/event-stream')
      ) {
        await response.body?.cancel()
        throw new Error('offline')
      }
      connection(true)
      refreshed = false
      captchaRetried = false
      delay = 500
      reader = response.body.getReader()
      const decoder = new SubmissionEventDecoder()
      for (;;) {
        const part = await reader.read()
        if (part.done || signal.aborted) break
        for (const raw of decoder.push(part.value)) {
          const event = JSON.parse(raw) as {
            sync?: boolean
            notice?: string
            onlinePeerIds?: string[]
          }
          if (event.onlinePeerIds) presence?.update(event.onlinePeerIds)
          if (event.sync || event.notice) changed()
          if (event.notice) {
            try {
              const value = JSON.parse(event.notice) as {
                conversationId?: unknown
                sequence?: unknown
              }
              if (
                typeof value.conversationId === 'string' &&
                Number.isSafeInteger(value.sequence) &&
                Number(value.sequence) > 0
              )
                notice({
                  conversationId: value.conversationId,
                  sequence: Number(value.sequence),
                })
            } catch {
              // Malformed or legacy notices still refresh normal chat views.
            }
          }
        }
      }
    } catch {
      /* Offline history remains usable; reconnect without losing drafts. */
      if (!signal.aborted) connection(false)
    } finally {
      await reader?.cancel().catch(() => undefined)
      reader?.releaseLock()
    }
    if (signal.aborted) break
    // The server closes healthy streams periodically for fresh authentication.
    // A clean EOF reconnects silently; a failed connection reports offline.
    await new Promise<void>((resolve) => {
      const abort = () => {
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort)
        resolve()
      }, delay)
      signal.addEventListener('abort', abort, { once: true })
    })
    delay = Math.min(delay * 2, 10000)
  }
}
