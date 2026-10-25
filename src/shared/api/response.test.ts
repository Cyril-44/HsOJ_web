import { describe, expect, it } from 'vitest'
import { responseData } from './response'

describe('API response handling', () => {
  it.each([413, 429, 502, 503, 504, 200])(
    'reports HTTP %s HTML without leaking a JSON parse error',
    (status) => {
      try {
        responseData('<html><h1>Proxy response</h1></html>', status)
        throw new Error('Expected rejection')
      } catch (error) {
        expect(error).not.toBeInstanceOf(SyntaxError)
        expect(error).toMatchObject({ status })
        expect((error as Error).message).not.toMatch(/Unexpected token|<html>/)
      }
    },
  )
  it('preserves the committed upload prefix from a failed batch', () => {
    const items = [{ id: 'file-id', path: 'first.in' }]
    expect(() =>
      responseData(
        JSON.stringify({
          error: { code: 'storage_error', details: { items } },
        }),
        503,
      ),
    ).toThrow(
      expect.objectContaining({ code: 'storage_error', details: { items } }),
    )
    expect(responseData('{"data":{"id":"file-id"},"error":null}', 201)).toEqual(
      { id: 'file-id' },
    )
  })
})
