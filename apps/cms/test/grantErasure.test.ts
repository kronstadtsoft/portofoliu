import {
  GRANT_ERASURE_BINDING,
  GRANT_ERASURE_ENTRYPOINT,
  type GrantErasureRpc,
  MCP_SERVICE_NAME,
} from '@portfolio/shared'
import type { CollectionBeforeDeleteHook } from 'payload'
import { describe, expect, it } from 'vitest'
import type { GrantErasureReach } from '../src/env'
import {
  erasureChain,
  REVOKE_FAILED_LOG,
  REVOKE_UNBOUND_LOG,
  REVOKE_UNREACHABLE_LOG,
  revokeOauthGrants,
} from '../src/hooks/cascade'
import wranglerSource from '../wrangler.jsonc?raw'
import { createFakeBucket } from './fakes/bucket'
import { runChain } from './fakes/chain'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const ADMIN = 1

const BOB = 2

const REVOKE_FAILED = 'the MCP worker is not answering'

const admin = { id: ADMIN, role: 'owner', status: 'active' } as Parameters<
  typeof createFakePayload
>[1]

const userRow = (id: number): OwnedRow => ({ id, owner: id, collection: 'users', role: 'member' })

const revoker = (asked: string[], fails: boolean | number = false): (() => GrantErasureReach) => {
  const failureCount = (): number => {
    if (fails === true) {
      return Number.POSITIVE_INFINITY
    }
    return fails === false ? 0 : fails
  }
  let failuresLeft = failureCount()
  const mcp: GrantErasureRpc = {
    revokeKeyGrants: () => Promise.resolve(0),
    revokeUserGrants: (userId: string): Promise<number> => {
      asked.push(userId)
      if (failuresLeft > 0) {
        failuresLeft -= 1
        return Promise.reject(new Error(REVOKE_FAILED))
      }
      return Promise.resolve(1)
    },
  }

  return () => mcp
}

const purge = async (reach: () => GrantErasureReach) => {
  const fake = createFakePayload([userRow(BOB)], admin)

  await revokeOauthGrants(reach)({
    id: BOB,
    req: fake.req,
  } as unknown as Parameters<CollectionBeforeDeleteHook>[0])

  return fake
}

describe('the OAuth grants a connected MCP client holds', () => {
  it('are revoked for the account being erased, the D1 cascade never reaching KV', async () => {
    const asked: string[] = []

    await purge(revoker(asked))

    expect(asked).toEqual([String(BOB)])
  })

  it('do not stop the erasure when the revocation fails, a half-erasure being worse', async () => {
    const asked: string[] = []

    await expect(purge(revoker(asked, true))).resolves.toBeDefined()
    expect(asked).toEqual([String(BOB), String(BOB)])
  })

  it('retry once on a transient failure and log nothing when the retry lands', async () => {
    const asked: string[] = []

    const fake = await purge(revoker(asked, 1))

    expect(asked).toEqual([String(BOB), String(BOB)])
    expect(fake.logs).toEqual([])
  })

  it('leave the failure in the log, the residual being bounded but not invisible', async () => {
    const fake = await purge(revoker([], true))

    expect(fake.logs).toHaveLength(1)
    expect(fake.logs[0]).toMatchObject({ msg: REVOKE_FAILED_LOG, err: REVOKE_FAILED, userId: BOB })
  })

  it('say nothing off the worker, where a seed script never had a grant to revoke', async () => {
    const fake = await purge(() => 'off-worker')

    expect(fake.logs).toEqual([])
  })

  it('report a worker that reached its context and still found no binding, which is a deploy fault', async () => {
    const fake = await purge(() => 'unbound')

    expect(fake.logs).toHaveLength(1)
    expect(fake.logs[0]).toMatchObject({ msg: REVOKE_UNBOUND_LOG, userId: BOB })
  })

  it('report a configured binding whose worker did not answer as an outage, not a deploy fault', async () => {
    const fake = await purge(() => 'unreachable')

    expect(fake.logs).toHaveLength(1)
    expect(fake.logs[0]).toMatchObject({ msg: REVOKE_UNREACHABLE_LOG, userId: BOB })
  })

  it('are asked for after the D1 rows have gone and before the surviving-row sweep', async () => {
    const fake = createFakePayload([userRow(BOB)], admin)
    const ledger = createFakeBucket([], fake.journal)
    const grants: GrantErasureRpc = {
      revokeKeyGrants: () => Promise.resolve(0),
      revokeUserGrants: () => {
        fake.journal.push('revoke')
        return Promise.resolve(1)
      },
    }

    await runChain(
      erasureChain({
        database: () => fake.d1,
        files: () => 'off-worker',
        grants: () => grants,
        ledger: () => ledger.bucket,
      }),
      BOB,
      fake.req,
    )

    const revoked = fake.journal.indexOf('revoke')
    expect(fake.journal.lastIndexOf('deleteMany:user-settings')).toBeLessThan(revoked)
    expect(fake.journal.indexOf('find:accounts', revoked)).toBeGreaterThan(revoked)
  })
})

describe('the binding that reaches the OAuth store', () => {
  interface WranglerConfig {
    readonly kv_namespaces?: readonly unknown[]
    readonly services?: readonly {
      readonly binding?: string
      readonly service?: string
      readonly entrypoint?: string
    }[]
  }

  const withoutComments = (source: string): string =>
    source
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('//'))
      .join('\n')

  const config = JSON.parse(withoutComments(wranglerSource)) as WranglerConfig

  it('is declared on this worker, naming the MCP worker and nothing else', () => {
    expect(config.services).toHaveLength(1)
    expect(config.services?.[0]?.binding).toBe(GRANT_ERASURE_BINDING)
    expect(config.services?.[0]?.service).toBe(MCP_SERVICE_NAME)
  })

  it('names the entrypoint, which is what keeps the revocation off the public internet', () => {
    expect(config.services?.[0]?.entrypoint).toBe(GRANT_ERASURE_ENTRYPOINT)
  })

  it('is an ask, not a second key: no KV namespace is bound to this worker', () => {
    expect(config.kv_namespaces).toBeUndefined()
  })
})
