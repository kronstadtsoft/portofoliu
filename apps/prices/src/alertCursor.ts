import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  type CurrencyCode,
  describeError,
  toCurrencyCode,
} from '@portfolio/shared'
import { ownerStateKey, readOwnerStates, writeOwnerStates } from './r2OwnerState'

// One object per member, mirroring state/alert-retries/<owner>.json so a member refresh only
// reads and updates that member's observation cursor without touching other members' baselines.
const CURSOR_PREFIX = 'state/alert-cursors/'

const cursorKey = (owner: number): string => ownerStateKey(CURSOR_PREFIX, owner)

const ALERT_KEY_PREFIX = 'alert:'

const alertCursorKey = (alertId: number): string => `${ALERT_KEY_PREFIX}${alertId}`

const isAlertCursorKey = (key: string): boolean => key.startsWith(ALERT_KEY_PREFIX)

const rollbackAlertCursors = (
  next: TenantCursors,
  baseline: TenantCursors,
  failedAlertIds: ReadonlySet<number>,
): TenantCursors => {
  if (failedAlertIds.size === 0) {
    return next
  }

  const merged = new Map(next)

  for (const alertId of failedAlertIds) {
    const key = alertCursorKey(alertId)
    const prior = baseline.get(key)

    if (prior === undefined) {
      merged.delete(key)
    } else {
      merged.set(key, prior)
    }
  }

  return merged
}

interface AlertCursor {
  readonly symbol?: string
  readonly price: number
  readonly currency: CurrencyCode
  readonly fetchedAt: string
}

type OwnerCursors = ReadonlyMap<string, AlertCursor>

type TenantCursors = OwnerCursors

type CursorBook = ReadonlyMap<number, OwnerCursors>

interface CursorState {
  readonly cursors: CursorBook
  readonly unreadableOwners: ReadonlySet<number>
  readonly listFailed: boolean
}

const parseTenantCursors = (raw: unknown): OwnerCursors => {
  const record = asRecord(raw)

  if (record === undefined) {
    return new Map()
  }

  const cursors = new Map<string, AlertCursor>()

  for (const [key, value] of Object.entries(record)) {
    const entry = asRecord(value)
    const symbol = asNonEmptyString(entry?.['symbol'])
    const price = asFiniteNumber(entry?.['price'])
    const currency = toCurrencyCode(asNonEmptyString(entry?.['currency']))
    const fetchedAt = asNonEmptyString(entry?.['fetchedAt'])

    if (
      price !== undefined &&
      price > 0 &&
      currency !== undefined &&
      fetchedAt !== undefined &&
      !Number.isNaN(Date.parse(fetchedAt))
    ) {
      cursors.set(key, { ...(symbol === undefined ? {} : { symbol }), price, currency, fetchedAt })
    }
  }

  return cursors
}

const settleCursors = async (
  bucket: R2Bucket,
  owner: number | null,
  errors: string[],
): Promise<CursorState> => {
  const read = await readOwnerStates(bucket, {
    prefix: CURSOR_PREFIX,
    owner,
    label: 'alert cursor',
    parse: (raw) => parseTenantCursors(raw),
    errors,
  })

  return {
    cursors: read.entries,
    unreadableOwners: read.unreadableOwners,
    listFailed: read.listFailed,
  }
}

const cursorsEqual = (left: OwnerCursors | undefined, right: OwnerCursors): boolean => {
  if (left === undefined || left.size !== right.size) {
    return false
  }

  for (const [key, entry] of left) {
    const other = right.get(key)

    if (
      other === undefined ||
      other.symbol !== entry.symbol ||
      other.price !== entry.price ||
      other.currency !== entry.currency ||
      other.fetchedAt !== entry.fetchedAt
    ) {
      return false
    }
  }

  return true
}

const keepCursors = async (
  bucket: R2Bucket,
  before: CursorState,
  afterByOwner: CursorBook,
  errors: string[],
  preserveOwners: ReadonlySet<number> = new Set(),
): Promise<void> => {
  if (before.listFailed) {
    return
  }

  const protectedOwner = (owner: number): boolean =>
    before.unreadableOwners.has(owner) || preserveOwners.has(owner)
  const updates: Array<readonly [number, Record<string, AlertCursor>]> = []

  for (const [owner, after] of afterByOwner) {
    if (
      !protectedOwner(owner) &&
      after.size > 0 &&
      !cursorsEqual(before.cursors.get(owner), after)
    ) {
      updates.push([owner, Object.fromEntries(after)])
    }
  }

  const removed = [...before.cursors.keys()].filter(
    (owner) => !protectedOwner(owner) && (afterByOwner.get(owner)?.size ?? 0) === 0,
  )

  if (updates.length === 0 && removed.length === 0) {
    return
  }

  await writeOwnerStates(bucket, {
    prefix: CURSOR_PREFIX,
    updates,
    removed,
    formatWriteError: (_owner, error) => `alert cursor write: ${describeError(error)}`,
    formatDeleteError: (error) => `alert cursor write: ${describeError(error)}`,
    errors,
  })
}

export type { AlertCursor, CursorBook, CursorState, OwnerCursors, TenantCursors }
export {
  alertCursorKey,
  CURSOR_PREFIX,
  cursorKey,
  isAlertCursorKey,
  keepCursors,
  rollbackAlertCursors,
  settleCursors,
}
