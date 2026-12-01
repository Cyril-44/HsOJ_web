import { http, unwrapResponse } from '../../shared/api/http'
import type {
  PrivilegedReason,
  ProblemBank,
  ProblemBankInput,
  ProblemBankUpdate,
  ProblemCreateRequest,
  ProblemDetail,
  ProblemEditorSnapshot,
  ProblemGrant,
  ProblemSummary,
  ProblemTag,
  ProblemType,
  IdeRunResult,
  LanguageCatalogEntry,
  BatchProblemGrants,
  TranslationTask,
  DeletedProblemSummary,
  ProblemACL,
} from './types'

type List<T> = { items: T[] }
type TagPage = { items: ProblemTag[]; hasMore: boolean }
/** 服务端分页结果（/problems 偏移分页）。 */
type Paged<T> = { items: T[]; total: number; page: number; pageSize: number }

export const problemApi = {
  fork: (
    slug: string,
    revisionId: string,
    targetSlug: string,
    idempotencyKey: string,
  ) =>
    unwrapResponse<ProblemDetail>(
      http.post(
        `/problems/${encodeURIComponent(slug)}/fork`,
        { revisionId, slug: targetSlug },
        { timeout: 0, headers: { 'Idempotency-Key': idempotencyKey } },
      ),
    ),
  sectionHistory: (
    slug: string,
    section: import('./types').ProblemHistorySection,
    query: { page?: number; pageSize?: number } = {},
  ) =>
    unwrapResponse<import('./types').SectionRevisionPage>(
      http.get(`/problems/${encodeURIComponent(slug)}/history/${section}`, {
        params: query,
      }),
    ),
  sectionHistoryDetail: (
    slug: string,
    section: import('./types').ProblemHistorySection,
    revisionId: string,
  ) =>
    unwrapResponse<import('./types').SectionRevision>(
      http.get(
        `/problems/${encodeURIComponent(slug)}/history/${section}/${encodeURIComponent(revisionId)}`,
      ),
    ),
  restoreSection: (
    slug: string,
    section: import('./types').ProblemHistorySection,
    revisionId: string,
    expectedRevision: number,
    reason: string,
  ) =>
    unwrapResponse<import('./editor-session').EditorAcknowledgement>(
      http.post(
        `/problems/${encodeURIComponent(slug)}/history/${section}/${encodeURIComponent(revisionId)}/restore`,
        { expectedRevision, reason },
      ),
    ),
  banks: () =>
    unwrapResponse<List<ProblemBank>>(http.get('/problems/catalog/banks')),
  createBank: (payload: ProblemBankInput) =>
    unwrapResponse<ProblemBank>(http.post('/admin/problem-banks', payload)),
  updateBank: (bankId: string, payload: ProblemBankUpdate) =>
    unwrapResponse<ProblemBank>(
      http.patch(`/admin/problem-banks/${encodeURIComponent(bankId)}`, payload),
    ),
  types: () =>
    unwrapResponse<List<ProblemType>>(http.get('/problems/catalog/types')),
  /**
   * 标签字典（designed）：q 为大小写不敏感子串匹配，缺省返回最常用标签，
   * 供标签选择器自动补全。后端未上线时调用方需自行兜底（仅显示“新建”）。
   */
  tags: (query: { q?: string; page?: number; limit?: number } = {}) =>
    unwrapResponse<TagPage>(
      http.get('/problems/catalog/tags', { params: query }),
    ),
  /** 语言全集（designed）：两级选择器的可选项。端点未上线时前端用内置目录回退。 */
  languageCatalog: () =>
    unwrapResponse<List<LanguageCatalogEntry>>(
      http.get('/problems/catalog/languages'),
    ),
  /** SQL scopes and filters are applied before server pagination. */
  list: (
    query: {
      ownerId?: string
      bankId?: string
      /** 多题库过滤（逗号分隔；命中任一）。 */
      bankIds?: string
      teamId?: string
      q?: string
      difficulty?: number
      tags?: string
      scope?: 'public' | 'owned' | 'shared' | 'all'
      page?: number
      pageSize?: number
    } = {},
  ) =>
    unwrapResponse<Paged<ProblemSummary>>(
      http.get('/problems', { params: query }),
    ),
  create: (payload: ProblemCreateRequest) =>
    unwrapResponse<ProblemDetail>(http.post('/problems', payload)),
  editor: (slug: string) =>
    unwrapResponse<ProblemEditorSnapshot>(http.get(`/problems/${slug}/editor`)),
  detail: (slug: string, query: { published?: boolean } = {}) =>
    unwrapResponse<ProblemDetail>(
      http.get(`/problems/${slug}`, { params: query }),
    ),
  retract: (slug: string, payload: PrivilegedReason) =>
    http.delete(`/problems/${slug}`, { data: payload }).then(() => undefined),
  restore: (slug: string, payload: PrivilegedReason) =>
    unwrapResponse<ProblemDetail>(
      http.post(`/problems/${slug}/restore`, payload),
    ),
  /**
   * 题目回收站（designed 契约）：全部已删除（retracted）题目，
   * 管理员专用；恢复复用 restore。端点未上线时页面显示可重试错误。
   */
  trash: (query: { q?: string; page?: number; pageSize?: number } = {}) =>
    unwrapResponse<Paged<DeletedProblemSummary>>(
      http.get('/admin/problems/trash', { params: query }),
    ),
  /** 发起 LLM 翻译（202 任务；429 普通用户超 1h/3 题；503 服务未配置）。 */
  translate: (
    slug: string,
    payload: { targetLocale: string; sourceBranch?: string },
  ) =>
    unwrapResponse<TranslationTask>(
      http.post(`/problems/${slug}/translate`, payload),
    ),
  /** 轮询翻译任务直至 done/failed。 */
  translateTask: (taskId: string) =>
    unwrapResponse<TranslationTask>(
      http.get(`/problems/translation-tasks/${encodeURIComponent(taskId)}`),
    ),
  /** 在线 IDE：同步编译运行一个样例输入，等待结果且不设固定超时。 */
  ideRun: (
    slug: string,
    payload: {
      language: string
      source: string
      input: string
      expectedOutput?: string
    },
  ) =>
    unwrapResponse<IdeRunResult>(
      http.post(`/problems/${slug}/ide/run`, payload, { timeout: 0 }),
    ),
  aclHistory: (slug: string, page = 1) =>
    unwrapResponse<Paged<import('./types').ProblemACLRevision>>(
      http.get(`/problems/${encodeURIComponent(slug)}/acl/history`, {
        params: { page, pageSize: 20 },
      }),
    ),
  aclHistoryDetail: (slug: string, id: string) =>
    unwrapResponse<import('./types').ProblemACLRevision>(
      http.get(
        `/problems/${encodeURIComponent(slug)}/acl/history/${encodeURIComponent(id)}`,
      ),
    ),
  grants: (slug: string) =>
    unwrapResponse<ProblemACL>(http.get(`/problems/${slug}/acl`)),
  updateACLSettings: (
    slug: string,
    payload: {
      expectedRevision: number
      testdataDownloadsEnabled: boolean
      reason: string
    },
  ) =>
    unwrapResponse<ProblemACL>(
      http.patch(`/problems/${encodeURIComponent(slug)}/acl/settings`, payload),
    ),
  batchGrants: (slug: string, payload: BatchProblemGrants) =>
    unwrapResponse<
      Partial<ProblemACL> & Pick<ProblemACL, 'revision' | 'items'>
    >(http.post(`/problems/${slug}/acl`, payload)),
}
