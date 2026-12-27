import type { Payload } from 'payload'

interface Statement {
  bind: (...values: unknown[]) => Statement
}

interface Answer {
  readonly meta: { readonly changes: number }
  readonly results?: readonly unknown[]
}

interface SqlClient {
  prepare: (query: string) => Statement
  batch: (statements: Statement[]) => Promise<Answer[]>
}

// The D1 adapter keeps the binding (or its read-replica session) here.
const clientOf = (payload: Payload): SqlClient =>
  (payload.db as unknown as { client: SqlClient }).client

const run = async (payload: Payload, query: string, ...values: unknown[]): Promise<Answer> => {
  const client = clientOf(payload)
  const [answer] = await client.batch([client.prepare(query).bind(...values)])
  return answer ?? { meta: { changes: 0 } }
}

const found = async (payload: Payload, query: string, ...values: unknown[]): Promise<boolean> =>
  ((await run(payload, query, ...values)).results?.length ?? 0) > 0

export { clientOf, found, run, type SqlClient }
