import type { RunSummary } from './run'

const MINUTE_MS = 60_000

const HOUR_MS = 60 * MINUTE_MS

const ALERT_KINDS = ['run-failed', 'run-degraded', 'housekeeping-failed'] as const

const DEGRADED_WINDOW_SIZE = 8

const FLAPPING_THRESHOLD = 4

const RECOVERY_CLEAN_STREAK = 2

type AlertKind = (typeof ALERT_KINDS)[number]

interface AlertRecord {
  readonly firstSeenAt: string
  readonly lastNotifiedAt: string | null
  readonly occurrences: number
}

interface AlertBook extends Partial<Record<AlertKind, AlertRecord>> {
  readonly recentDegraded?: readonly boolean[]
}

interface MutableAlertBook extends Partial<Record<AlertKind, AlertRecord>> {
  recentDegraded?: readonly boolean[]
}

interface AlertPolicy {
  readonly graceMs: number
  readonly repeatMs: number
  readonly confirmWithinMs?: number
}

interface FailingDecision {
  readonly book: AlertBook
  readonly notify: boolean
  readonly seen: AlertRecord
}

interface HealthyDecision {
  readonly book: AlertBook
  readonly recovered: boolean
  readonly record: AlertRecord | null
}

const POLICIES: Record<AlertKind, AlertPolicy> = {
  'run-failed': { graceMs: 0, repeatMs: 6 * HOUR_MS, confirmWithinMs: 6 * HOUR_MS },
  'run-degraded': { graceMs: HOUR_MS, repeatMs: 24 * HOUR_MS },
  'housekeeping-failed': { graceMs: 0, repeatMs: 12 * HOUR_MS },
}

const degradedReasons = (summary: RunSummary): readonly string[] => {
  const reasons: string[] = []

  if (summary.quotesFailed > 0) {
    reasons.push(
      `${summary.quotesFailed} of ${summary.heldSymbols.length} held symbols could not be priced by any source`,
    )
  }

  if (summary.deferredHeldCount > 0) {
    reasons.push(
      `${summary.deferredHeldCount} held ${summary.deferredHeldCount === 1 ? 'symbol was' : 'symbols were'} deferred by scheduling caps`,
    )
  }

  if (summary.quotesRejected > 0) {
    reasons.push(`${summary.quotesRejected} price observations were rejected`)
  }

  if (summary.partial) {
    reasons.push('the run deadline passed before every stage finished')
  }

  if (summary.snapshotsKept > 0) {
    reasons.push(
      `${summary.snapshotsKept} of ${summary.tenants} tenants kept an earlier snapshot, because this run lost valuations the stored row had`,
    )
  }

  if (summary.snapshotsSkipped > 0) {
    reasons.push(
      `${summary.snapshotsSkipped} of ${summary.tenants} tenants got no snapshot, because this run could not read their holdings at all`,
    )
  }

  if (summary.snapshotsFailed > 0) {
    reasons.push(`${summary.snapshotsFailed} snapshot upserts failed`)
  }

  if (summary.errors.length > 0) {
    reasons.push(`${summary.errors.length} non-fatal errors were collected`)
  }

  return reasons
}

const appendDegradedWindow = (
  window: readonly boolean[] | undefined,
  degraded: boolean,
  keepAllClean = false,
): readonly boolean[] | undefined => {
  const next = [...(window ?? []), degraded].slice(-DEGRADED_WINDOW_SIZE)

  return keepAllClean || next.some(Boolean) ? next : undefined
}

const countDegraded = (window: readonly boolean[] | undefined): number =>
  (window ?? []).filter(Boolean).length

const trailingCleanCount = (window: readonly boolean[] | undefined): number => {
  let count = 0

  for (let index = (window?.length ?? 0) - 1; index >= 0; index -= 1) {
    if (window?.[index] === false) {
      count += 1
    } else {
      break
    }
  }

  return count
}

const buildBook = (
  book: AlertBook,
  options: {
    readonly omitKind?: AlertKind
    readonly setKind?: readonly [AlertKind, AlertRecord]
    readonly recentDegraded?: readonly boolean[] | undefined
    readonly overrideWindow?: boolean
  } = {},
): AlertBook => {
  const next: MutableAlertBook = {}

  for (const key of ALERT_KINDS) {
    const record = book[key]

    if (key !== options.omitKind && record !== undefined) {
      next[key] = record
    }
  }

  if (options.setKind !== undefined) {
    next[options.setKind[0]] = options.setKind[1]
  }

  const window = options.overrideWindow === true ? options.recentDegraded : book.recentDegraded

  if (window !== undefined) {
    next.recentDegraded = window
  }

  return next
}

const elapsedSince = (iso: string | null, now: Date): number | null =>
  iso === null ? null : now.getTime() - Date.parse(iso)

const noteFailing = (book: AlertBook, kind: AlertKind, now: Date): FailingDecision => {
  const known = book[kind]
  const seen: AlertRecord =
    known === undefined
      ? { firstSeenAt: now.toISOString(), lastNotifiedAt: null, occurrences: 1 }
      : { ...known, occurrences: known.occurrences + 1 }
  const policy = POLICIES[kind]
  const waited = elapsedSince(seen.firstSeenAt, now) ?? 0
  const sinceNotified = elapsedSince(seen.lastNotifiedAt, now)
  const nextWindow =
    kind === 'run-degraded' ? appendDegradedWindow(book.recentDegraded, true) : book.recentDegraded
  // Only bypass graceMs when the rolling window actually flapped (at least one clean tick between
  // degraded ticks, spanning >= 5 ticks / 1h) so 45m of continuous degradation still respects 1h grace.
  const flapping =
    kind === 'run-degraded' &&
    countDegraded(nextWindow) >= FLAPPING_THRESHOLD &&
    (nextWindow?.includes(false) ?? false)
  const notify =
    (policy.confirmWithinMs === undefined || seen.occurrences > 1) &&
    (waited >= policy.graceMs || flapping) &&
    (sinceNotified === null || sinceNotified >= policy.repeatMs)

  return {
    book: buildBook(book, {
      setKind: [kind, seen],
      recentDegraded: nextWindow,
      overrideWindow: kind === 'run-degraded',
    }),
    notify,
    seen,
  }
}

const markNotified = (book: AlertBook, kind: AlertKind, at: Date): AlertBook => {
  const known = book[kind]

  if (known === undefined) {
    return book
  }

  return buildBook(book, { setKind: [kind, { ...known, lastNotifiedAt: at.toISOString() }] })
}

const noteHealthy = (book: AlertBook, kind: AlertKind, now: Date): HealthyDecision => {
  const known = book[kind]

  if (kind === 'run-degraded') {
    const nextWindow = appendDegradedWindow(
      book.recentDegraded,
      false,
      known?.lastNotifiedAt !== undefined && known.lastNotifiedAt !== null,
    )

    if (known === undefined) {
      return {
        book:
          book.recentDegraded === undefined && nextWindow === undefined
            ? book
            : buildBook(book, { recentDegraded: nextWindow, overrideWindow: true }),
        recovered: false,
        record: null,
      }
    }

    if (known.lastNotifiedAt !== null) {
      const windowHealthy =
        countDegraded(nextWindow) < FLAPPING_THRESHOLD &&
        trailingCleanCount(nextWindow) >= RECOVERY_CLEAN_STREAK

      if (!windowHealthy) {
        return {
          book: buildBook(book, { recentDegraded: nextWindow, overrideWindow: true }),
          recovered: false,
          record: null,
        }
      }

      return {
        book: buildBook(book, {
          omitKind: kind,
          recentDegraded: undefined,
          overrideWindow: true,
        }),
        recovered: true,
        record: known,
      }
    }

    return {
      book: buildBook(book, {
        omitKind: kind,
        recentDegraded: nextWindow,
        overrideWindow: true,
      }),
      recovered: false,
      record: known,
    }
  }

  if (known === undefined) {
    return { book, recovered: false, record: null }
  }

  const { confirmWithinMs } = POLICIES[kind]
  const age = now.getTime() - Date.parse(known.firstSeenAt)

  if (known.lastNotifiedAt === null && confirmWithinMs !== undefined && age < confirmWithinMs) {
    return { book, recovered: false, record: null }
  }

  return {
    book: buildBook(book, { omitKind: kind }),
    recovered: known.lastNotifiedAt !== null,
    record: known,
  }
}

export type { AlertBook, AlertKind, AlertRecord }
export {
  ALERT_KINDS,
  DEGRADED_WINDOW_SIZE,
  degradedReasons,
  FLAPPING_THRESHOLD,
  HOUR_MS,
  markNotified,
  noteFailing,
  noteHealthy,
  POLICIES,
  RECOVERY_CLEAN_STREAK,
}
