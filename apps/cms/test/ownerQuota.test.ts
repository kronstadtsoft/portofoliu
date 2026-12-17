import { describe, expect, it } from 'vitest'
import {
  capDocuments,
  capQuoteSymbols,
  capUploadedBytes,
  MEMBER_DOCUMENT_QUOTAS,
  MEMBER_RESEARCH_QUOTE_SYMBOLS,
  MEMBER_STORAGE_BYTES,
  OWNER_CEILING_FACTOR,
} from '../src/hooks/quota'
import type { User } from '../src/payload-types'
import { createFakePayload, type OwnedRow } from './fakes/payload'

type Actor = Pick<User, 'id' | 'role' | 'status'>

const ADMIN = 1

const BOB = 2

const MEGABYTE = 1_048_576

const KEYS = MEMBER_DOCUMENT_QUOTAS['api-keys']

const admin = { id: ADMIN, role: 'owner', status: 'active' } as Actor

const bob = { id: BOB, role: 'member', status: 'active' } as Actor

const machine = { id: 3, role: 'agent', status: 'active' } as Actor

const holding = (count: number, actor: Actor) => {
  const rows = Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    owner: Number(actor.id),
    collection: 'api-keys',
  }))
  const { req, calls } = createFakePayload(rows, actor)
  const args = { data: {}, operation: 'create', req } as unknown as Parameters<
    ReturnType<typeof capDocuments>
  >[0]

  return { calls, run: () => Promise.resolve(capDocuments('api-keys')(args)) }
}

const uploading = (stored: readonly OwnedRow[], actor: Actor) => {
  const { req } = createFakePayload(stored, actor)
  const args = {
    data: {},
    operation: 'create',
    req: { ...req, file: { size: MEGABYTE } },
  } as unknown as Parameters<typeof capUploadedBytes>[0]

  return () => Promise.resolve(capUploadedBytes(args))
}

const watching = (count: number, actor: Actor) => {
  const rows = Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    owner: Number(actor.id),
    collection: 'research',
    quoteSymbol: `SYM${index}`,
  }))
  const { req } = createFakePayload(rows, actor)
  const args = {
    data: { quoteSymbol: 'SNN.RO' },
    operation: 'create',
    req,
  } as unknown as Parameters<typeof capQuoteSymbols>[0]

  return () => Promise.resolve(capQuoteSymbols(args))
}

describe('the ceiling the owner is held to', () => {
  it('is ten times a member ceiling, generous but finite where there used to be none', async () => {
    await expect(holding(KEYS, admin).run()).resolves.toBeDefined()
    await expect(holding(KEYS * OWNER_CEILING_FACTOR - 1, admin).run()).resolves.toBeDefined()
    await expect(holding(KEYS * OWNER_CEILING_FACTOR, admin).run()).rejects.toThrow(
      new RegExp(`limit of ${KEYS * OWNER_CEILING_FACTOR} API keys`),
    )
  })

  it('tells the owner to raise the limit rather than to write in for more', async () => {
    await expect(holding(KEYS * OWNER_CEILING_FACTOR, admin).run()).rejects.toThrow(
      /raise the limit in the quota hook and redeploy/,
    )
    await expect(holding(KEYS, bob).run()).rejects.toThrow(
      /write to contact@kronstadtsoft\.ro to ask for a higher limit/,
    )
  })

  it('leaves the agent exempt, and spends no count query proving it', async () => {
    const { calls, run } = holding(KEYS * OWNER_CEILING_FACTOR, machine)

    await expect(run()).resolves.toBeDefined()
    expect(calls).toHaveLength(0)
  })

  it('gives the owner ten times the storage and still refuses the byte over it', async () => {
    const full = [{ id: 99, owner: ADMIN, filesize: MEMBER_STORAGE_BYTES * OWNER_CEILING_FACTOR }]

    await expect(uploading(full, admin)()).rejects.toThrow(/2000 MB/)
    await expect(uploading([], admin)()).resolves.toBeDefined()
  })

  it('carries the owner past a member quote-symbol cap and stops them at ten times it', async () => {
    const ceiling = MEMBER_RESEARCH_QUOTE_SYMBOLS * OWNER_CEILING_FACTOR

    await expect(watching(MEMBER_RESEARCH_QUOTE_SYMBOLS, admin)()).resolves.toMatchObject({
      quoteSymbol: 'SNN.RO',
    })
    await expect(watching(ceiling, admin)()).rejects.toThrow(
      new RegExp(`already pricing ${ceiling} research notes`),
    )
  })
})
