import { env as bindings } from 'cloudflare:workers'
import { GRANT_ERASURE_ENTRYPOINT, isGrantErasureRpc, MCP_ORIGIN } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { GRANT_PAGE, GrantErasure } from '../src/erasure'
import * as entry from '../src/index'
import { executionContext } from './fakes/bindings'
import { consentEnv } from './fakes/consent'

const ERASED = '1'

const BYSTANDER = '10'

const NOT_FOUND = 404

const grantKey = (userId: string, grantId: string): string => `grant:${userId}:${grantId}`

const grantRow = (userId: string, grantId: string): string =>
  JSON.stringify({
    id: grantId,
    clientId: 'client-1',
    userId,
    scope: ['read'],
    metadata: { label: 'Claude', keyId: 7 },
    encryptedProps: 'sealed',
    createdAt: 1_760_000_000,
  })

const staged = (grants: readonly [string, string][]) => {
  const { env, kv } = consentEnv()

  for (const [userId, grantId] of grants) {
    kv.store.set(grantKey(userId, grantId), grantRow(userId, grantId))
  }

  return { env, kv, erasure: new GrantErasure(executionContext(), env) }
}

const held = (kv: { store: Map<string, string> }): readonly string[] =>
  [...kv.store.keys()].sort((left, right) => left.localeCompare(right))

describe('revoking every grant an erased account held', () => {
  it('empties the store of that account, the D1 cascade never reaching KV', async () => {
    const { erasure, kv } = staged([
      [ERASED, 'g1'],
      [ERASED, 'g2'],
    ])

    await expect(erasure.revokeUserGrants(ERASED)).resolves.toBe(2)
    expect(held(kv)).toEqual([])
  })

  it('leaves an account whose id merely starts the same, the key prefix ending in a colon', async () => {
    const { erasure, kv } = staged([
      [ERASED, 'g1'],
      [BYSTANDER, 'g9'],
    ])

    await erasure.revokeUserGrants(ERASED)

    expect(held(kv)).toEqual([grantKey(BYSTANDER, 'g9')])
  })

  it('takes the tokens minted under each grant with it', async () => {
    const { erasure, kv } = staged([[ERASED, 'g1']])
    kv.store.set(`token:${ERASED}:g1:t1`, JSON.stringify({ id: 't1' }))
    kv.store.set(`token:${ERASED}:g1:t2`, JSON.stringify({ id: 't2' }))

    await erasure.revokeUserGrants(ERASED)

    expect(held(kv)).toEqual([])
  })

  it('walks every page, an account holding more grants than one listing returns', async () => {
    const many = Array.from({ length: GRANT_PAGE + 3 }, (_, index): [string, string] => [
      ERASED,
      `g${String(index).padStart(3, '0')}`,
    ])
    const { erasure, kv } = staged(many)

    await expect(erasure.revokeUserGrants(ERASED)).resolves.toBe(many.length)
    expect(held(kv)).toEqual([])
  })

  it('answers zero for an account that never connected anything', async () => {
    const { erasure } = staged([])

    await expect(erasure.revokeUserGrants(ERASED)).resolves.toBe(0)
  })

  it('gives up loudly rather than looping when the store refuses to empty', async () => {
    const { env, kv } = staged([[ERASED, 'g1']])
    const stubborn = {
      ...env,
      OAUTH_KV: { ...(kv.kv as unknown as object), delete: () => Promise.resolve() },
    } as unknown as Env
    const erasure = new GrantErasure(executionContext(), stubborn)

    await expect(erasure.revokeUserGrants(ERASED)).rejects.toThrow(/still listed after/)
  })

  it('refuses anything but the numeric id of one account, prefixes being what KV lists on', async () => {
    const { erasure, kv } = staged([[ERASED, 'g1']])

    for (const asked of ['  ', '', '1:g1', '1 OR 1', 'bob@e2e.invalid']) {
      await expect(erasure.revokeUserGrants(asked)).rejects.toThrow(/numeric id of one account/)
    }

    expect(held(kv)).toEqual([grantKey(ERASED, 'g1')])
  })
})

describe('reaching the revocation from the public internet', () => {
  const paths = [
    '/internal/revoke-grants',
    '/erasure',
    '/grants/revoke',
    '/GrantErasure',
    '/revokeUserGrants',
  ]

  it('is not possible: the public router answers 404 and touches no grant', async () => {
    for (const path of paths) {
      const { env, kv } = staged([[ERASED, 'g1']])

      for (const method of ['GET', 'POST']) {
        const response = await entry.default.fetch(
          new Request(`${MCP_ORIGIN}${path}`, {
            method,
            headers: { 'content-type': 'application/json' },
            ...(method === 'POST' ? { body: JSON.stringify({ userId: ERASED }) } : {}),
          }),
          env,
          executionContext(),
        )

        expect(response.status, `${method} ${path} was answered`).toBe(NOT_FOUND)
      }

      expect(held(kv), `${path} revoked a grant`).toEqual([grantKey(ERASED, 'g1')])
    }
  })

  it('has no fetch handler, so not even a service binding can reach it over HTTP', () => {
    expect((GrantErasure.prototype as { fetch?: unknown }).fetch).toBeUndefined()
  })

  it('is exported from the worker entry under the name the CMS binding asks for', () => {
    expect(Object.keys(entry)).toContain(GRANT_ERASURE_ENTRYPOINT)
    expect(entry.GrantErasure).toBe(GrantErasure)
  })
})

// The binding is declared optional, because that declaration is global to this project and the
// deployed worker has no `services` block. Only the test pool binds it, so the test proves it.
const boundStub = (): object => {
  const stub = bindings.MCP

  if (stub === undefined) {
    throw new Error('the test pool bound no MCP service')
  }

  return stub
}

describe('the stub a service binding hands the CMS', () => {
  it('passes the guard the CMS narrows it with, so a bound worker never reads as unbound', () => {
    expect(isGrantErasureRpc(boundStub())).toBe(true)
  })

  it('answers the revocation through that guard, the narrowed type matching the runtime', async () => {
    const stub = boundStub()

    if (!isGrantErasureRpc(stub)) {
      throw new Error('the binding presented no revocation method')
    }

    await expect(stub.revokeUserGrants(ERASED)).resolves.toBe(0)
  })

  it('is what the guard answers for: an object without the method is refused', () => {
    expect(isGrantErasureRpc({})).toBe(false)
    expect(isGrantErasureRpc({ revokeUserGrants: 1 })).toBe(false)
  })
})
