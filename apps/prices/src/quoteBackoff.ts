import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  describeError,
  parseJson,
} from '@portfolio/shared'

const BACKOFF_KEY = 'state/quote-backoff.json'

const BACKOFF_THRESHOLD = 3

const BACKOFF_BASE_MINUTES = 60

const BACKOFF_MAX_MINUTES = 24 * 60

const MS_PER_MINUTE = 60_000

const MAX_BACKOFF_ENTRIES = 2000

interface BackoffEntry {
  readonly consecutiveFailures: number
  readonly retryAfter: string
}

type BackoffState = ReadonlyMap<string, BackoffEntry>

const parseBackoffState = (raw: unknown): BackoffState => {
  const record = asRecord(raw)

  if (record === undefined) {
    return new Map()
  }

  const state = new Map<string, BackoffEntry>()

  for (const [symbol, value] of Object.entries(record)) {
    if (state.size >= MAX_BACKOFF_ENTRIES) {
      break
    }

    const entry = asRecord(value)
    const consecutiveFailures = asFiniteNumber(entry?.['consecutiveFailures'])
    const retryAfter = asNonEmptyString(entry?.['retryAfter'])

    if (
      consecutiveFailures !== undefined &&
      consecutiveFailures >= 1 &&
      retryAfter !== undefined &&
      !Number.isNaN(Date.parse(retryAfter))
    ) {
      state.set(symbol, {
        consecutiveFailures: Math.floor(consecutiveFailures),
        retryAfter,
      })
    }
  }

  return state
}

const settleBackoff = async (bucket: R2Bucket, errors: string[]): Promise<BackoffState> => {
  try {
    const object = await bucket.get(BACKOFF_KEY)

    return object === null ? new Map() : parseBackoffState(parseJson(await object.text()))
  } catch (error) {
    errors.push(`quote backoff read: ${describeError(error)}`)

    return new Map()
  }
}

const backedOffSymbols = (state: BackoffState, now: Date): ReadonlySet<string> => {
  const skipped = new Set<string>()
  const nowMs = now.getTime()

  for (const [symbol, entry] of state) {
    if (entry.consecutiveFailures >= BACKOFF_THRESHOLD && Date.parse(entry.retryAfter) > nowMs) {
      skipped.add(symbol)
    }
  }

  return skipped
}

const delayMinutesFor = (consecutiveFailures: number): number => {
  if (consecutiveFailures < BACKOFF_THRESHOLD) {
    return 0
  }

  const exponent = Math.min(consecutiveFailures - BACKOFF_THRESHOLD, 10)

  return Math.min(BACKOFF_MAX_MINUTES, BACKOFF_BASE_MINUTES * 2 ** exponent)
}

const updateBackoff = (
  previous: BackoffState,
  resolved: ReadonlySet<string>,
  failedWatched: readonly string[],
  now: Date,
): BackoffState => {
  const next = new Map<string, BackoffEntry>()
  const nowMs = now.getTime()

  for (const [symbol, entry] of previous) {
    if (!resolved.has(symbol)) {
      next.set(symbol, entry)
    }
  }

  for (const symbol of failedWatched) {
    const consecutiveFailures = (previous.get(symbol)?.consecutiveFailures ?? 0) + 1
    const delayMinutes = delayMinutesFor(consecutiveFailures)
    const retryAfter = new Date(nowMs + delayMinutes * MS_PER_MINUTE).toISOString()

    next.set(symbol, { consecutiveFailures, retryAfter })
  }

  if (next.size <= MAX_BACKOFF_ENTRIES) {
    return next
  }

  return new Map([...next.entries()].slice(-MAX_BACKOFF_ENTRIES))
}

const statesEqual = (left: BackoffState, right: BackoffState): boolean => {
  if (left.size !== right.size) {
    return false
  }

  for (const [symbol, entry] of left) {
    const other = right.get(symbol)

    if (
      other === undefined ||
      other.consecutiveFailures !== entry.consecutiveFailures ||
      other.retryAfter !== entry.retryAfter
    ) {
      return false
    }
  }

  return true
}

const keepBackoff = async (
  bucket: R2Bucket,
  before: BackoffState,
  after: BackoffState,
  errors: string[],
): Promise<void> => {
  if (statesEqual(before, after)) {
    return
  }

  try {
    if (after.size > 0) {
      await bucket.put(BACKOFF_KEY, JSON.stringify(Object.fromEntries(after)), {
        httpMetadata: { contentType: 'application/json' },
      })
    } else if (before.size > 0) {
      await bucket.delete(BACKOFF_KEY)
    }
  } catch (error) {
    errors.push(`quote backoff write: ${describeError(error)}`)
  }
}

export type { BackoffEntry, BackoffState }
export {
  BACKOFF_KEY,
  BACKOFF_THRESHOLD,
  backedOffSymbols,
  keepBackoff,
  settleBackoff,
  updateBackoff,
}
