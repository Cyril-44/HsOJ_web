import { http } from '../../shared/api/http'
import type { Problem } from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function unwrapData(value: unknown): unknown {
  if (!isRecord(value) || !('data' in value)) return value
  return value.data
}

function normalizeProblem(value: unknown, index: number): Problem {
  const record = isRecord(value) ? value : {}
  const id = typeof record.id === 'string' || typeof record.id === 'number' ? String(record.id) : `problem-${index}`
  const title = typeof record.title === 'string' ? record.title : `Problem ${index + 1}`
  return {
    id,
    slug: typeof record.slug === 'string' ? record.slug : id,
    title,
    difficulty: typeof record.difficulty === 'string' ? record.difficulty : undefined,
    statement: typeof record.statement === 'string' ? record.statement : undefined,
    description: typeof record.description === 'string' ? record.description : undefined,
    input: typeof record.input === 'string' ? record.input : undefined,
    output: typeof record.output === 'string' ? record.output : undefined,
  }
}

function normalizeProblemList(value: unknown): Problem[] {
  const payload = unwrapData(value)
  const items = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.items)
      ? payload.items
      : []
  return items.map(normalizeProblem)
}

export const problemApi = {
  list: () => http.get<unknown>('/api/v1/problems').then((response) => normalizeProblemList(response.data)),
}
