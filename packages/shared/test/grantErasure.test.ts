import { describe, expect, it } from 'vitest'
import { isGrantErasureRpc } from '../src/grantErasure'

// What a service-binding stub answers with when the target worker is not running. Measured
// against getPlatformProxy on apps/cms/wrangler.jsonc with portfolio-mcp absent.
const NOT_RUNNING = 'Worker "portfolio-mcp" not found. Make sure it is running locally.'

const unreachableStub = (): object =>
  new Proxy(
    {},
    {
      has: () => {
        throw new Error(NOT_RUNNING)
      },
      get: () => {
        throw new Error(NOT_RUNNING)
      },
    },
  )

describe('isGrantErasureRpc', () => {
  it('accepts an object carrying the entrypoint method', () => {
    expect(isGrantErasureRpc({ revokeUserGrants: () => Promise.resolve(0) })).toBe(true)
  })

  it('refuses an object without the method', () => {
    expect(isGrantErasureRpc({ fetch: () => Promise.resolve(0) })).toBe(false)
  })

  it('refuses an object carrying the name as a non-function', () => {
    expect(isGrantErasureRpc({ revokeUserGrants: 'yes' })).toBe(false)
  })

  // The caller catches this and answers 'unreachable'. Absorbing it here would report a
  // missing binding, which sends an operator to edit a `services` block that is correct.
  it('propagates the throw from a stub whose worker is not running', () => {
    expect(() => isGrantErasureRpc(unreachableStub())).toThrow(NOT_RUNNING)
  })
})
