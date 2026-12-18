import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { CmsError, isRateLimited } from './cms'
import { rateLimitRefusal } from './limits'

const UNAUTHORIZED = 401

const FORBIDDEN = 403

const NOT_FOUND = 404

const REVOKED =
  'Portofoliu refused this key. The member most likely removed this connection in ' +
  'Settings, or the account was suspended. Nothing can be read or written until they ' +
  'connect again. Do not retry.'

const REFUSED_READ =
  'Portofoliu refused this read. The record may belong to another ledger. Check the id ' +
  'against the list tools.'

const REFUSED_WRITE =
  'Portofoliu refused this write. The record may belong to another ledger, or the change ' +
  'is not allowed. Read the record again before deciding whether to retry.'

const MISSING =
  'No record with that id exists in this ledger. Read the matching list tool for the id.'

const UNREACHABLE_READ = 'Portofoliu could not be reached. Try again in a moment.'

const UNREACHABLE_WRITE =
  'Portofoliu could not be reached. Check the record before repeating a write: it may ' +
  'have been saved.'

const UNFINISHED_READ = 'Portofoliu could not complete the request. Try again in a moment.'

const UNFINISHED_WRITE =
  'Portofoliu could not complete the request. Check the record before repeating a write.'

class BadInput extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BadInput'
  }
}

interface Reworded {
  readonly writes?: boolean
  readonly forbidden?: string
}

const said = (text: string): CallToolResult => ({ content: [{ type: 'text', text }] })

const ok = (value: unknown): CallToolResult =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...said(JSON.stringify(value)), structuredContent: value as Record<string, unknown> }
    : said(JSON.stringify(value))

const failed = (text: string): CallToolResult => ({ ...said(text), isError: true })

const describe = (error: unknown, reworded: Reworded): string => {
  if (error instanceof BadInput) {
    return error.message
  }

  if (isRateLimited(error)) {
    return rateLimitRefusal(error)
  }

  const writes = reworded.writes === true

  if (!(error instanceof CmsError)) {
    return writes ? UNREACHABLE_WRITE : UNREACHABLE_READ
  }

  if (error.status === UNAUTHORIZED) {
    return REVOKED
  }

  if (error.status === FORBIDDEN) {
    return `${reworded.forbidden ?? (writes ? REFUSED_WRITE : REFUSED_READ)} ${error.detail}`
  }

  if (error.status === NOT_FOUND) {
    return MISSING
  }

  if (error.status >= 500) {
    return writes ? UNFINISHED_WRITE : UNFINISHED_READ
  }

  return `Portofoliu refused this call: ${error.detail}`
}

const WRITING: Reworded = { writes: true }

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
  readonly nextCursor?: string
  readonly note?: string
}

interface Window {
  readonly page: number
  readonly limit: number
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

const pagedNote = (from: number, to: number, total: number): string =>
  `Rows ${from} to ${to} of ${total}. Pass nextCursor as cursor for the next rows, or narrow ` +
  'the question.'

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

const limitArg = (fallback: number, max = MAX_LIMIT) =>
  z
    .number()
    .int()
    .min(1)
    .max(max)
    .default(fallback)
    .describe(`How many rows at most. Defaults to ${fallback}, hard ceiling ${max}.`)

const CURSOR_SHAPE = /^[1-9][0-9]{0,5}:[1-9][0-9]{0,2}$/u

const cursorArg = z
  .string()
  .max(16)
  .optional()
  .describe('The nextCursor of an earlier answer, to read the rows after it with the same filters.')

const cursorFor = (window: Window): string => btoa(`${window.page}:${window.limit}`)

/** Where a list resumes: the cursor fixes the page size it was issued for, up to the tool's max. */
const windowOf = (cursor: string | undefined, limit: number, max = MAX_LIMIT): Window => {
  if (cursor === undefined) {
    return { page: 1, limit }
  }

  let decoded = ''
  try {
    decoded = atob(cursor)
  } catch {
    decoded = ''
  }

  if (!CURSOR_SHAPE.test(decoded)) {
    throw new BadInput('cursor: not a cursor this server issued. Omit it to start from the top.')
  }

  const [page = '1', size = String(limit)] = decoded.split(':')

  return { page: Number(page), limit: Math.min(Number(size), max) }
}

const pageParams = (window: Window): Record<string, string> => ({
  limit: String(window.limit),
  page: String(window.page),
})

const pagedFrom = <T>(rows: readonly T[], total: number, window: Window): Page<T> => {
  const before = (window.page - 1) * window.limit
  const more = total > before + rows.length && rows.length > 0

  return {
    rows,
    returned: rows.length,
    total,
    truncated: more,
    ...(more
      ? {
          nextCursor: cursorFor({ page: window.page + 1, limit: window.limit }),
          note: pagedNote(before + 1, before + rows.length, total),
        }
      : {}),
  }
}

const SIGNIFICANT = 6

const significant = (value: number): number => Number(value.toPrecision(SIGNIFICANT))

/** Drops absent values so a row carries only what it says; an empty list says nothing too. */
const compact = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(compact)
  }

  if (typeof value !== 'object' || value === null) {
    return value
  }

  const kept = Object.entries(value).flatMap(([key, entry]) =>
    entry === null || entry === undefined || (Array.isArray(entry) && entry.length === 0)
      ? []
      : [[key, compact(entry)] as const],
  )

  return Object.fromEntries(kept)
}

export type { Cap, Page, Reworded, Window }
export {
  answering,
  BadInput,
  compact,
  cursorArg,
  limitArg,
  MAX_LIMIT,
  paged,
  pagedFrom,
  pageParams,
  significant,
  WRITING,
  windowOf,
}
