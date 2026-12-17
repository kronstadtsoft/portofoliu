import { TENANT_COLLECTION_SLUGS } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import {
  capDocuments,
  capQuoteSymbols,
  capUploadedBytes,
  HISTORY_FACTOR,
  MEMBER_DOCUMENT_QUOTAS,
  MEMBER_RESEARCH_QUOTE_SYMBOLS,
  MEMBER_STORAGE_BYTES,
  MEMBER_UPLOAD_BYTES,
  QUOTA_EXEMPT_COLLECTIONS,
  UNREADABLE_SIZE,
} from '../src/hooks/quota'
import type { User } from '../src/payload-types'
import { createFakePayload, type OwnedRow } from './fakes/payload'

const BOB = 2

const MEGABYTE = 1_048_576

type Actor = Pick<User, 'id' | 'role' | 'status'>

const bob = { id: BOB, role: 'member', status: 'active' } as Actor

const agent = { id: 3, role: 'agent', status: 'active' } as Actor

const SELF = 10

type HookArgs = Parameters<typeof capUploadedBytes>[0]

interface Attempt {
  readonly rows: readonly OwnedRow[]
  readonly incoming?: number
  readonly replacing?: number
  readonly data?: Record<string, unknown>
}

const attempt = ({ data = {}, incoming, replacing, rows }: Attempt) => {
  const { req, calls } = createFakePayload(rows, bob)
  const original = rows.find((row) => row.id === replacing)
  const args = {
    data,
    operation: replacing === undefined ? 'create' : 'update',
    originalDoc: original,
    req: incoming === undefined ? req : { ...req, file: { size: incoming } },
  } as unknown as HookArgs

  return { calls, run: () => Promise.resolve(capUploadedBytes(args)) }
}

const filled = (megabytes: number): OwnedRow[] => [
  { id: 99, owner: BOB, filesize: megabytes * MEGABYTE },
]

describe('MEMBER_DOCUMENT_QUOTAS', () => {
  it('accounts for every tenant collection, by a quota or by a written-down exemption', () => {
    const accounted = [...Object.keys(MEMBER_DOCUMENT_QUOTAS), ...QUOTA_EXEMPT_COLLECTIONS].sort()

    expect(accounted).toEqual([...TENANT_COLLECTION_SLUGS].sort())
  })

  it('caps how many keys one account can hold at once', async () => {
    const held = Array.from({ length: MEMBER_DOCUMENT_QUOTAS['api-keys'] }, (_, index) => ({
      id: index + 1,
      owner: BOB,
      collection: 'api-keys',
    }))
    const { req } = createFakePayload(held, bob)
    const args = { data: {}, operation: 'create', req } as unknown as Parameters<
      ReturnType<typeof capDocuments>
    >[0]

    await expect(Promise.resolve(capDocuments('api-keys')(args))).rejects.toThrow(
      new RegExp(`limit of ${MEMBER_DOCUMENT_QUOTAS['api-keys']} API keys`),
    )
  })
})

type QuoteHookArgs = Parameters<typeof capQuoteSymbols>[0]

interface QuoteAttempt {
  readonly data: Record<string, unknown>
  readonly originalDoc?: OwnedRow
  readonly rows?: readonly OwnedRow[]
  readonly actor?: Pick<User, 'id' | 'role' | 'status'>
}

const watching = (count: number, owner = BOB): OwnedRow[] =>
  Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    owner,
    collection: 'research',
    quoteSymbol: `SYM${index}`,
  }))

const settingsRow = (cap: number, owner = BOB): OwnedRow => ({
  id: 900 + owner,
  owner,
  collection: 'user-settings',
  researchQuoteSymbolCap: cap,
})

const quoteAttempt = ({ actor, data, originalDoc, rows = [] }: QuoteAttempt) => {
  const { req, calls } = createFakePayload(rows, actor ?? bob)
  const args = {
    data,
    operation: originalDoc === undefined ? 'create' : 'update',
    originalDoc,
    req,
  } as unknown as QuoteHookArgs

  return { calls, run: () => Promise.resolve(capQuoteSymbols(args)) }
}

describe('capQuoteSymbols', () => {
  it('refuses a new quote symbol once the account is at the cap', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      rows: watching(MEMBER_RESEARCH_QUOTE_SYMBOLS),
    })

    await expect(run()).rejects.toThrow(/as many as one ledger can watch/)
  })

  it('honours a lower cap set on the account settings row', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      rows: [...watching(2), settingsRow(2)],
    })

    await expect(run()).rejects.toThrow(/already pricing 2 research notes/)
  })

  it('lets the owner raise a member past the built-in default', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      rows: [...watching(MEMBER_RESEARCH_QUOTE_SYMBOLS), settingsRow(200)],
    })

    await expect(run()).resolves.toMatchObject({ quoteSymbol: 'SNN.RO' })
  })

  it('falls back to the built-in default when no cap is configured', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      rows: [
        ...watching(MEMBER_RESEARCH_QUOTE_SYMBOLS),
        { id: 900, owner: BOB, collection: 'user-settings' },
      ],
    })

    await expect(run()).rejects.toThrow(
      new RegExp(`already pricing ${MEMBER_RESEARCH_QUOTE_SYMBOLS} research notes`),
    )
  })

  it('ignores another tenant’s cap row', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      rows: [...watching(2), settingsRow(200, BOB + 1), settingsRow(2)],
    })

    await expect(run()).rejects.toThrow(/already pricing 2 research notes/)
  })

  it('caps an update that newly sets a quote symbol, not only a create', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      originalDoc: { id: SELF, owner: BOB, quoteSymbol: null },
      rows: [...watching(MEMBER_RESEARCH_QUOTE_SYMBOLS), { id: SELF, owner: BOB }],
    })

    await expect(run()).rejects.toThrow(/as many as one ledger can watch/)
  })

  it('lets a note already carrying a symbol change it at the cap', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'TLV.RO' },
      originalDoc: { id: 1, owner: BOB, quoteSymbol: 'SYM0' },
      rows: watching(MEMBER_RESEARCH_QUOTE_SYMBOLS),
    })

    await expect(run()).resolves.toMatchObject({ quoteSymbol: 'TLV.RO' })
  })

  it('counts only the notes that carry a symbol', async () => {
    const { calls, run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      rows: [...watching(2), { id: 90, owner: BOB }, { id: 91, owner: BOB, quoteSymbol: null }],
    })

    await expect(run()).resolves.toMatchObject({ quoteSymbol: 'SNN.RO' })
    expect(calls[0]?.collection).toBe('research')
  })

  it('does not count another tenant’s watched notes', async () => {
    const { run } = quoteAttempt({
      data: { quoteSymbol: 'SNN.RO' },
      rows: watching(MEMBER_RESEARCH_QUOTE_SYMBOLS, BOB + 1),
    })

    await expect(run()).resolves.toMatchObject({ quoteSymbol: 'SNN.RO' })
  })

  it('normalises a blank quote symbol to null and spends no count', async () => {
    const { calls, run } = quoteAttempt({
      data: { quoteSymbol: '  ' },
      rows: watching(MEMBER_RESEARCH_QUOTE_SYMBOLS),
    })

    await expect(run()).resolves.toMatchObject({ quoteSymbol: null })
    expect(calls).toHaveLength(0)
  })

  it('leaves a write that does not touch the field alone', async () => {
    const { calls, run } = quoteAttempt({
      data: { company: 'Sanofi' },
      rows: watching(MEMBER_RESEARCH_QUOTE_SYMBOLS),
    })

    await expect(run()).resolves.toMatchObject({ company: 'Sanofi' })
    expect(calls).toHaveLength(0)
  })

  it('exempts the agent, which writes for no member and holds no ledger of its own', async () => {
    const { calls, run } = quoteAttempt({
      actor: agent,
      data: { quoteSymbol: 'SNN.RO' },
      rows: watching(MEMBER_RESEARCH_QUOTE_SYMBOLS),
    })

    await expect(run()).resolves.toMatchObject({ quoteSymbol: 'SNN.RO' })
    expect(calls).toHaveLength(0)
  })
})

describe('capUploadedBytes', () => {
  it('refuses a replacement file over the per-file ceiling', async () => {
    const { run } = attempt({
      incoming: 4000 * MEGABYTE,
      replacing: SELF,
      rows: [{ id: SELF, owner: BOB, filesize: 1024 }],
    })

    await expect(run()).rejects.toThrow(/larger than 25 MB/)
  })

  it('counts a replacement against the storage budget', async () => {
    const { run } = attempt({
      incoming: 10 * MEGABYTE,
      replacing: SELF,
      rows: [...filled(194), { id: SELF, owner: BOB, filesize: MEGABYTE }],
    })

    await expect(run()).rejects.toThrow(/all the space your ledger has/)
  })

  it('does not charge twice for the file the update replaces', async () => {
    const { run } = attempt({
      incoming: 11 * MEGABYTE,
      replacing: SELF,
      rows: [...filled(185), { id: SELF, owner: BOB, filesize: 10 * MEGABYTE }],
    })

    await expect(run()).resolves.toBeDefined()
  })

  it('leaves an update that carries no file alone', async () => {
    const { calls, run } = attempt({ replacing: SELF, rows: filled(199) })

    await expect(run()).resolves.toBeDefined()
    expect(calls).toHaveLength(0)
  })

  it('still refuses an oversized first upload', async () => {
    const { run } = attempt({ incoming: MEMBER_UPLOAD_BYTES + 1, rows: [] })

    await expect(run()).rejects.toThrow(/larger than 25 MB/)
  })

  it('refuses a negative uploaded size instead of letting it shrink the total', async () => {
    const { run } = attempt({ incoming: -500 * MEGABYTE, rows: filled(199) })

    await expect(run()).rejects.toThrow(UNREADABLE_SIZE)
  })

  it('refuses a size that is not a finite number', async () => {
    const infinite = attempt({ incoming: Number.POSITIVE_INFINITY, rows: [] })
    const notANumber = attempt({ incoming: Number.NaN, rows: [] })
    const declaredNegative = attempt({ data: { filesize: -1 }, rows: [] })
    const declaredText = attempt({ data: { filesize: '0' }, rows: [] })

    await expect(infinite.run()).rejects.toThrow(UNREADABLE_SIZE)
    await expect(notANumber.run()).rejects.toThrow(UNREADABLE_SIZE)
    await expect(declaredNegative.run()).rejects.toThrow(UNREADABLE_SIZE)
    await expect(declaredText.run()).rejects.toThrow(UNREADABLE_SIZE)
  })

  it('ignores a filesize a PATCH declares without uploading a file', async () => {
    const { calls, run } = attempt({
      data: { filesize: -999 * MEGABYTE },
      replacing: SELF,
      rows: [...filled(199), { id: SELF, owner: BOB, filesize: MEGABYTE }],
    })

    await expect(run()).resolves.toBeDefined()
    expect(calls).toHaveLength(0)
  })

  it('does not let a stored negative size hide the bytes of the other files', async () => {
    const { run } = attempt({
      incoming: 2 * MEGABYTE,
      rows: [...filled(199), { id: 98, owner: BOB, filesize: -500 * MEGABYTE }],
    })

    await expect(run()).rejects.toThrow(/all the space your ledger has/)
  })

  it('still refuses a first upload that would overflow the budget', async () => {
    const { run } = attempt({ incoming: MEGABYTE, rows: filled(MEMBER_STORAGE_BYTES / MEGABYTE) })

    await expect(run()).rejects.toThrow(/all the space your ledger has/)
  })
})

describe('the holdings and research quotas count only what is still live', () => {
  type DocumentArgs = Parameters<ReturnType<typeof capDocuments>>[0]

  const QUOTA = MEMBER_DOCUMENT_QUOTAS.holdings

  const holdings = (open: number, closed: number): OwnedRow[] =>
    Array.from({ length: open + closed }, (_, index) => ({
      id: index + 1,
      owner: BOB,
      collection: 'holdings',
      closedAt: index < open ? null : '2025-01-01T00:00:00.000Z',
    }))

  const notes = (following: number, passed: number): OwnedRow[] =>
    Array.from({ length: following + passed }, (_, index) => ({
      id: index + 1,
      owner: BOB,
      collection: 'research',
      status: index < following ? 'watchlist' : 'passed',
    }))

  const run = (
    collection: 'holdings' | 'research',
    rows: readonly OwnedRow[],
    operation: 'create' | 'update',
    data: Record<string, unknown>,
    originalDoc?: OwnedRow,
  ) => {
    const { req } = createFakePayload(rows, bob)
    const args = { data, operation, originalDoc, req } as unknown as DocumentArgs
    return Promise.resolve(capDocuments(collection)(args))
  }

  it('lets a member with a full quota of closed holdings add an open one', async () => {
    await expect(run('holdings', holdings(10, QUOTA), 'create', {})).resolves.toEqual({})
  })

  it('refuses a new holding once the open ones reach the quota, and says what to do', async () => {
    await expect(run('holdings', holdings(QUOTA, 0), 'create', {})).rejects.toThrow(
      /limit of 300 open holdings in your ledger\. Close or delete one you no longer hold, or write to contact@kronstadtsoft\.ro/,
    )
  })

  it('refuses reopening a holding when the open ones are at the quota', async () => {
    const rows = holdings(QUOTA, 1)
    const closed = rows.at(-1)
    await expect(run('holdings', rows, 'update', { closedAt: null }, closed)).rejects.toThrow(
      /300 open holdings/,
    )
  })

  it('lets an ordinary edit through at the quota', async () => {
    const rows = holdings(QUOTA, 0)
    await expect(run('holdings', rows, 'update', { name: 'x' }, rows[0])).resolves.toEqual({
      name: 'x',
    })
  })

  it('keeps the table bounded at three times the quota, closed rows included', async () => {
    await expect(
      run('holdings', holdings(1, QUOTA * HISTORY_FACTOR - 1), 'create', {}),
    ).rejects.toThrow(/keeps 900 holdings, counting closed and passed ones/)
  })

  it('does not count notes marked passed, and refuses un-passing one at the quota', async () => {
    const quota = MEMBER_DOCUMENT_QUOTAS.research
    await expect(run('research', notes(5, quota), 'create', {})).resolves.toEqual({})
    const rows = notes(quota, 1)
    await expect(
      run('research', rows, 'update', { status: 'watchlist' }, rows.at(-1)),
    ).rejects.toThrow(/200 research notes not marked passed/)
  })
})
