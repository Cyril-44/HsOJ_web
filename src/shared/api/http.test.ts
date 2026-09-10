import { afterEach, describe, expect, it } from 'vitest'
import { createIdempotencyKey } from './http'

const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

function replaceCrypto(value: unknown) {
  Object.defineProperty(globalThis, 'crypto', {
    value,
    configurable: true,
  })
}

afterEach(() => {
  if (originalCryptoDescriptor) {
    Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor)
  }
})

describe('createIdempotencyKey', () => {
  it('creates RFC 4122 version-4 keys when randomUUID is unavailable', () => {
    replaceCrypto({ getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) })

    expect(createIdempotencyKey()).toMatch(uuidPattern)
  })

  it('creates keys even in environments without Web Crypto', () => {
    replaceCrypto(undefined)

    const keys = Array.from({ length: 100 }, () => createIdempotencyKey())

    expect(keys[0]).toMatch(uuidPattern)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
