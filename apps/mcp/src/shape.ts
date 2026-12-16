import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { CmsError, isRateLimited } from './cms'
import { rateLimitRefusal } from './limits'

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const NOT_FOUND = 404

const REVOKED =
  'Portofoliu refused this key. The member most likely revoked this connection from ' +
  'Settings, or the account was suspended. Nothing can be read or written until they ' +
  'connect again — do not retry.'

const REFUSED =
  'Portofoliu refused this call. Either the member revoked this connection from Settings, ' +
  'or it was approved for reading only, or the row belongs to another account. Portofoliu ' +
  'refuses all three the same way, so this cannot be told apart from here. Do not retry.'

const MISSING = 'Portofoliu has no such row on this account. Check the id and try again.'

class BadInput extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BadInput'
  }
}

interface Reworded {
  readonly forbidden?: string
}

const said = (text: string): CallToolResult => ({ content: [{ type: 'text', text }] })

const ok = (value: unknown): CallToolResult => said(JSON.stringify(value))

const failed = (text: string): CallToolResult => ({ ...said(text), isError: true })

const describe = (error: unknown, reworded: Reworded): string => {
  if (error instanceof BadInput) {
    return error.message
  }

  if (isRateLimited(error)) {
    return rateLimitRefusal(error)
  }

  if (!(error instanceof CmsError)) {
    return 'Portofoliu could not be reached. Check the record before repeating a write.'
  }

  if (error.status === UNAUTHORIZED) {
    return REVOKED
  }

  if (error.status === FORBIDDEN) {
    return `${reworded.forbidden ?? REFUSED} ${error.detail}`
  }

  if (error.status === NOT_FOUND) {
    return MISSING
  }

  if (error.status >= 500) {
    return 'Portofoliu could not complete the request. Check the record before repeating a write.'
  }

  return `Portofoliu refused this call: ${error.detail}`
}

const answering = async (
  produce: () => Promise<unknown>,
  reworded: Reworded = {},
): Promise<CallToolResult> => {
  try {
    return ok(await produce())
  } catch (error) {
    return failed(describe(error, reworded))
  }
}

interface Page<T> {
  readonly rows: readonly T[]
  readonly returned: number
  readonly total: number
  readonly truncated: boolean
  readonly note?: string
}

const MAX_LIMIT = 300

const BY_ACCOUNT = 'Narrow the question instead, for instance by account.'

interface Cap {
  readonly max: number
  readonly narrow?: string
}

const truncationNote = (shown: number, total: number, limit: number): string =>
  `Only the first ${shown} of ${total} rows are here, because limit was ${limit}. Ask again ` +
  'with a higher limit, or narrow the question.'

const cappedNote = (shown: number, total: number, limit: number, narrow: string): string =>
  `Only the first ${shown} of ${total} rows are here, and limit is already at its ceiling ` +
  `of ${limit} — the result is capped. ${narrow}`

const noteFor = (
  truncated: boolean,
  shown: number,
  total: number,
  limit: number,
  cap: Cap | undefined,
): string | undefined => {
  if (!truncated) {
    return undefined
  }

  if (cap !== undefined && limit >= cap.max) {
    return cappedNote(shown, total, limit, cap.narrow ?? BY_ACCOUNT)
  }

  return truncationNote(shown, total, limit)
}

const paged = <T>(rows: readonly T[], total: number, limit: number, cap?: Cap): Page<T> => {
  const truncated = total > rows.length
  const note = noteFor(truncated, rows.length, total, limit, cap)

  return {
    rows,
    returned: rows.length,
    total,
    truncated,
    ...(note === undefined ? {} : { note }),
  }
}

const limitArg = (fallback: number) =>
  z
    .number()
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .default(fallback)
    .describe(`How many rows at most. Defaults to ${fallback}, hard ceiling ${MAX_LIMIT}.`)

export type { Cap, Reworded }
export { answering, BadInput, limitArg, MAX_LIMIT, paged }
