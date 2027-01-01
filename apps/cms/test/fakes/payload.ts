import type { PayloadRequest, Where } from 'payload'
import { isPrivileged } from '../../src/access/owner'
import type { User } from '../../src/payload-types'

interface OwnedRow {
  readonly id: number
  readonly account?: number | null
  readonly archived?: boolean
  readonly closedAt?: string | null
  readonly email?: string
  readonly name?: string
  readonly title?: string
  readonly role?: string
  readonly status?: string
  readonly label?: string
  readonly grantClient?: string
  readonly grantTxn?: string
  readonly sessions?: readonly { id: string; createdAt: string; expiresAt: string }[]
  readonly owner: number
  readonly filesize?: number
  readonly quoteSymbol?: string | null
  readonly symbol?: string | null
  readonly valuation?: string
  readonly lifecycle?: string
  readonly researchQuoteSymbolCap?: number
  readonly collection?: string
  readonly createdAt?: string
  readonly filename?: string
  readonly at?: string
}

interface CountCall {
  readonly collection: string
  readonly overrideAccess: boolean | undefined
  readonly where: Where | undefined
}

interface FakeOptions {
  readonly undeletable?: readonly string[]
  readonly throwing?: readonly string[]
}

interface DeleteCall extends CountCall {
  readonly context: Record<string, unknown> | undefined
}

interface WriteCall {
  readonly collection: string
  readonly id: number | string | null
  readonly data: Record<string, unknown>
  readonly overrideAccess: boolean | undefined
}

interface FakePayload {
  readonly req: PayloadRequest
  readonly calls: CountCall[]
  readonly updates: WriteCall[]
  readonly creates: WriteCall[]
  readonly deletes: CountCall[]
  readonly userDeletes: DeleteCall[]
  readonly journal: string[]
  readonly d1: D1Database
  readonly logs: Record<string, unknown>[]
  readonly surviving: () => readonly OwnedRow[]
}

type Actor = Pick<User, 'id' | 'role' | 'status'> | null

const equalsNumber = (value: unknown, expected: unknown): boolean =>
  Number(value) === Number(expected)

const matchesClause = (row: object, clause: Where): boolean => {
  if ('and' in clause && Array.isArray(clause['and'])) {
    return (clause['and'] as Where[]).every((child) => matches(row, child))
  }
  if ('or' in clause && Array.isArray(clause['or'])) {
    return (clause['or'] as Where[]).some((child) => matches(row, child))
  }
  return Object.entries(clause).every(([field, constraint]) => {
    const value = (row as Record<string, unknown>)[field]
    const rule = constraint as Record<string, unknown>

    if ('in' in rule) {
      return (rule['in'] as readonly unknown[]).some((expected) =>
        typeof expected === 'string' ? value === expected : equalsNumber(value, expected),
      )
    }

    if ('less_than' in rule) {
      return typeof value === 'string' && value < String(rule['less_than'])
    }

    if ('less_than_equal' in rule) {
      return typeof value === 'string' && value <= String(rule['less_than_equal'])
    }

    if ('greater_than' in rule) {
      return typeof value === 'string' && value > String(rule['greater_than'])
    }

    if ('exists' in rule) {
      return (value !== undefined && value !== null) === (rule['exists'] === true)
    }

    if ('equals' in rule) {
      const expected = rule['equals']
      return typeof expected === 'string' || typeof value === 'string'
        ? value === expected
        : equalsNumber(value, expected)
    }

    const unwanted = rule['not_equals']
    return typeof unwanted === 'string' ? value !== unwanted : !equalsNumber(value, unwanted)
  })
}

const matches = (row: object, where: Where | undefined): boolean => {
  if (where === undefined) {
    return true
  }

  return matchesClause(row, where)
}

const readable = (rows: readonly OwnedRow[], user: Actor, overrideAccess: unknown): OwnedRow[] => {
  if (overrideAccess === true) {
    return [...rows]
  }

  if (isPrivileged(user)) {
    return [...rows]
  }

  return rows.filter((row) => row.owner === user?.id)
}

const createFakePayload = (
  rows: readonly OwnedRow[],
  user: Actor,
  options: FakeOptions = {},
): FakePayload => {
  const calls: CountCall[] = []
  const updates: WriteCall[] = []
  const creates: WriteCall[] = []
  const deletes: CountCall[] = []
  const userDeletes: DeleteCall[] = []
  const journal: string[] = []
  const logs: Record<string, unknown>[] = []
  let live: readonly OwnedRow[] = [...rows]

  const record = (into: WriteCall[]) => (args: Record<string, unknown>) => {
    const id = args['id']
    into.push({
      collection: String(args['collection']),
      data: (args['data'] ?? {}) as Record<string, unknown>,
      id: typeof id === 'number' || typeof id === 'string' ? id : null,
      overrideAccess: args['overrideAccess'] as boolean | undefined,
    })
    return Promise.resolve(args['data'])
  }

  const chosen = (args: Record<string, unknown>): OwnedRow[] => {
    const collection = String(args['collection'])
    const id = args['id']

    return readable(live, user, args['overrideAccess'])
      .filter((row) => row.collection === undefined || row.collection === collection)
      .filter((row) => id === undefined || row.id === id)
      .filter((row) => matches(row, args['where'] as Where | undefined))
  }

  const trace = (into: CountCall[]) => (args: Record<string, unknown>) => {
    into.push({
      collection: String(args['collection']),
      overrideAccess: args['overrideAccess'] as boolean | undefined,
      where: args['where'] as Where | undefined,
    })

    return chosen(args)
  }

  const select = trace(calls)

  const drop = (doomed: readonly OwnedRow[], collection: string): void => {
    if (options.undeletable?.includes(collection) !== true) {
      live = live.filter((row) => !doomed.includes(row))
    }
  }

  const remove = (args: Record<string, unknown>) => {
    journal.push(`delete:${String(args['collection'])}`)
    userDeletes.push({
      collection: String(args['collection']),
      context: args['context'] as Record<string, unknown> | undefined,
      overrideAccess: args['overrideAccess'] as boolean | undefined,
      where: args['where'] as Where | undefined,
    })
    const doomed = trace(deletes)(args)
    drop(doomed, String(args['collection']))

    return Promise.resolve({ docs: doomed, errors: [] })
  }

  const deleteMany = (args: Record<string, unknown>) => {
    const collection = String(args['collection'])
    journal.push(`deleteMany:${collection}`)

    if (options.throwing?.includes(collection) === true) {
      return Promise.reject(new Error(`${collection} is locked`))
    }

    drop(trace(deletes)({ ...args, overrideAccess: true }), collection)

    return Promise.resolve()
  }

  const versionsOf = (args: Record<string, unknown>): OwnedRow[] => {
    const where = args['where'] as Partial<Record<string, { equals?: unknown }>>
    const owner = where['version.owner']?.equals

    return live.filter(
      (row) => row.collection === `versions:${String(args['collection'])}` && row.owner === owner,
    )
  }

  const VERSION_DELETE = /^DELETE FROM "_(\w+)_v" WHERE version_owner_id = \?$/

  const d1 = {
    prepare: (query: string) => ({
      bind: (owner: unknown) => ({
        run: () => {
          journal.push(`d1:${query}`)
          if (options.throwing?.includes('d1') === true) {
            return Promise.reject(new Error('too many SQL variables'))
          }
          const versioned = VERSION_DELETE.exec(query)?.[1]
          if (versioned !== undefined) {
            const table = `versions:${versioned}`
            drop(
              live.filter((row) => row.collection === table && row.owner === owner),
              table,
            )
          }
          return Promise.resolve({ success: true })
        },
      }),
    }),
  }

  const payload = {
    count: (args: Record<string, unknown>) => {
      journal.push(`count:${String(args['collection'])}`)
      return Promise.resolve({ totalDocs: select(args).length })
    },
    countVersions: (args: Record<string, unknown>) =>
      Promise.resolve({ totalDocs: versionsOf(args).length }),
    db: { binding: d1, deleteMany },
    create: record(creates),
    delete: remove,
    find: (args: Record<string, unknown>) => {
      journal.push(`find:${String(args['collection'])}`)
      const docs = select(args)
      return Promise.resolve({ docs, totalDocs: docs.length })
    },
    findByID: (args: Record<string, unknown>) =>
      Promise.resolve(live.find((row) => row.id === args['id'])),
    logger: {
      error: (entry: Record<string, unknown>) => {
        logs.push(entry)
      },
    },
    update: record(updates),
  }

  return {
    req: { context: {}, payload, user } as unknown as PayloadRequest,
    calls,
    creates,
    d1: d1 as unknown as D1Database,
    deletes,
    journal,
    logs,
    surviving: () => live,
    updates,
    userDeletes,
  }
}

export type { CountCall, DeleteCall, FakeOptions, FakePayload, OwnedRow, WriteCall }
export { createFakePayload, matches }
