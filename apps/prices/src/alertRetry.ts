import {
  asArray,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  describeError,
  toCurrencyCode,
} from '@portfolio/shared'
import type { AlertEventInput } from './cmsAlerts'
import {
  type OwnerStateRead,
  ownerStateKey,
  readOwnerStates,
  writeOwnerStates,
} from './r2OwnerState'

// One object per member, so a member's own run reads and writes only their crossings and never
// writes back another member's from a copy that a concurrent run has since changed.
const RETRY_PREFIX = 'state/alert-retries/'

const retryKey = (owner: number): string => ownerStateKey(RETRY_PREFIX, owner)

interface Firing extends AlertEventInput {
  readonly link: string
}

type RetryState = OwnerStateRead<readonly Firing[]>

const toFiring = (value: unknown): readonly Firing[] => {
  const record = asRecord(value)
  const owner = asFiniteNumber(record?.['owner'])
  const alert = asFiniteNumber(record?.['alert'])
  const firedAt = asNonEmptyString(record?.['firedAt'])
  const message = asNonEmptyString(record?.['message'])
  const price = asFiniteNumber(record?.['price'])
  const currency = toCurrencyCode(asNonEmptyString(record?.['currency']))
  const link = asNonEmptyString(record?.['link'])

  return owner === undefined ||
    alert === undefined ||
    firedAt === undefined ||
    message === undefined ||
    price === undefined ||
    currency === undefined ||
    link === undefined
    ? []
    : [{ owner, alert, firedAt, message, price, currency, link }]
}

/** The crossings owed to one member, or to every member when `owner` is null, by member. */
const settleRetries = async (
  bucket: R2Bucket,
  owner: number | null,
  errors: string[],
): Promise<RetryState> =>
  readOwnerStates(bucket, {
    prefix: RETRY_PREFIX,
    owner,
    label: 'alert retry',
    parse: (raw, keyOwner, key) => {
      const firings = (asArray(raw) ?? [])
        .flatMap(toFiring)
        .filter((firing) => firing.owner === keyOwner && retryKey(firing.owner) === key)

      return firings.length > 0 ? firings : null
    },
    errors,
  })

/**
 * Stores what each member of the run is still owed and drops the object of a member it read
 * who is owed nothing now, a member who has left included. Returns the set of owners whose
 * pending firings could not be persisted so the caller can preserve their alert cursors.
 */
const keepRetries = async (
  bucket: R2Bucket,
  before: RetryState,
  after: readonly Firing[],
  errors: string[],
): Promise<ReadonlySet<number>> => {
  const owed = retriesByOwner(after)
  const failedOwners = new Set<number>()
  const updates: Array<readonly [number, readonly Firing[]]> = []

  for (const [owner, firings] of owed) {
    if (before.listFailed || before.unreadableOwners.has(owner)) {
      failedOwners.add(owner)
    } else {
      updates.push([owner, firings])
    }
  }

  const settled = before.listFailed
    ? []
    : [...before.entries.keys()].filter(
        (owner) => !before.unreadableOwners.has(owner) && !owed.has(owner),
      )

  if (updates.length === 0 && settled.length === 0) {
    return failedOwners
  }

  const writeFailed = await writeOwnerStates(bucket, {
    prefix: RETRY_PREFIX,
    updates,
    removed: settled,
    formatWriteError: (_owner, error) =>
      `alert retry write, ${after.length} crossing(s) may not be kept for the next run: ${describeError(error)}`,
    formatDeleteError: (error) =>
      `alert retry write, ${after.length} crossing(s) may not be kept for the next run: ${describeError(error)}`,
    errors,
  })

  for (const owner of writeFailed) {
    failedOwners.add(owner)
  }

  return failedOwners
}

const retriesByOwner = (firings: readonly Firing[]): ReadonlyMap<number, readonly Firing[]> => {
  const grouped = new Map<number, Firing[]>()

  for (const firing of firings) {
    grouped.set(firing.owner, [...(grouped.get(firing.owner) ?? []), firing])
  }

  return grouped
}

export type { Firing as PendingFiring, RetryState }
export { keepRetries, retryKey, settleRetries }
