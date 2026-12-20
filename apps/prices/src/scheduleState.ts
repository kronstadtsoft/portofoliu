import { asNonEmptyString, asRecord, describeError, parseJson } from '@portfolio/shared'

const SCHEDULE_ATTEMPTS_KEY = 'state/schedule-attempts.json'

const MAX_SCHEDULE_ATTEMPTS = 2000

const SCHEDULE_ATTEMPTS_TTL_MS = 7 * 24 * 60 * 60 * 1000

type ScheduleAttempts = ReadonlyMap<string, string>

const parseScheduleAttempts = (raw: unknown): ScheduleAttempts => {
  const record = asRecord(raw)

  if (record === undefined) {
    return new Map()
  }

  const attempts = new Map<string, string>()

  for (const [symbol, value] of Object.entries(record)) {
    if (attempts.size >= MAX_SCHEDULE_ATTEMPTS) {
      break
    }

    const at = asNonEmptyString(value)

    if (at !== undefined && !Number.isNaN(Date.parse(at))) {
      attempts.set(symbol, at)
    }
  }

  return attempts
}

const settleScheduleAttempts = async (
  bucket: R2Bucket,
  errors: string[],
): Promise<ScheduleAttempts> => {
  try {
    const object = await bucket.get(SCHEDULE_ATTEMPTS_KEY)

    return object === null ? new Map() : parseScheduleAttempts(parseJson(await object.text()))
  } catch (error) {
    errors.push(`schedule attempts read: ${describeError(error)}`)

    return new Map()
  }
}

const updateScheduleAttempts = (
  previous: ScheduleAttempts,
  attempted: Iterable<string>,
  now: Date,
): ScheduleAttempts => {
  const next = new Map<string, string>()
  const nowMs = now.getTime()
  const nowIso = now.toISOString()

  for (const [symbol, at] of previous) {
    const atMs = Date.parse(at)

    if (!Number.isNaN(atMs) && nowMs - atMs <= SCHEDULE_ATTEMPTS_TTL_MS) {
      next.set(symbol, at)
    }
  }

  for (const symbol of attempted) {
    next.set(symbol, nowIso)
  }

  if (next.size <= MAX_SCHEDULE_ATTEMPTS) {
    return next
  }

  const newest = [...next.entries()]
    .sort((left, right) => left[1].localeCompare(right[1]))
    .slice(-MAX_SCHEDULE_ATTEMPTS)

  return new Map(newest)
}

const attemptsEqual = (left: ScheduleAttempts, right: ScheduleAttempts): boolean => {
  if (left.size !== right.size) {
    return false
  }

  for (const [symbol, at] of left) {
    if (right.get(symbol) !== at) {
      return false
    }
  }

  return true
}

const keepScheduleAttempts = async (
  bucket: R2Bucket,
  before: ScheduleAttempts,
  after: ScheduleAttempts,
  errors: string[],
): Promise<void> => {
  if (attemptsEqual(before, after)) {
    return
  }

  try {
    if (after.size > 0) {
      await bucket.put(SCHEDULE_ATTEMPTS_KEY, JSON.stringify(Object.fromEntries(after)), {
        httpMetadata: { contentType: 'application/json' },
      })
    } else if (before.size > 0) {
      await bucket.delete(SCHEDULE_ATTEMPTS_KEY)
    }
  } catch (error) {
    errors.push(`schedule attempts write: ${describeError(error)}`)
  }
}

export type { ScheduleAttempts }
export {
  keepScheduleAttempts,
  MAX_SCHEDULE_ATTEMPTS,
  SCHEDULE_ATTEMPTS_KEY,
  SCHEDULE_ATTEMPTS_TTL_MS,
  settleScheduleAttempts,
  updateScheduleAttempts,
}
