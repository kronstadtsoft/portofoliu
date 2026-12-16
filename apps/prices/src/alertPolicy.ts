import type { RunSummary } from './run'

const MINUTE_MS = 60_000

const HOUR_MS = 60 * MINUTE_MS

const ALERT_KINDS = ['run-failed', 'run-degraded', 'backup-failed'] as const

type AlertKind = (typeof ALERT_KINDS)[number]

interface AlertRecord {
  readonly firstSeenAt: string
  readonly lastNotifiedAt: string | null
  readonly occurrences: number
}

type AlertBook = Partial<Record<AlertKind, AlertRecord>>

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
  'backup-failed': { graceMs: 0, repeatMs: 12 * HOUR_MS },
}

const degradedReasons = (summary: RunSummary): readonly string[] => {
  const reasons: string[] = []

  if (summary.quotesFailed > 0) {
    reasons.push(
      `${summary.quotesFailed} of ${summary.heldSymbols.length} held symbols could not be priced by any source`,
    )
  }

  if (summary.quotesRejected > 0) {
    reasons.push(`${summary.quotesRejected} price writes were rejected by the magnitude guard`)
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

const withoutKind = (book: AlertBook, kind: AlertKind): AlertBook => {
  const next: AlertBook = {}

  for (const key of ALERT_KINDS) {
    const record = book[key]

    if (key !== kind && record !== undefined) {
      next[key] = record
    }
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
  const notify =
    (policy.confirmWithinMs === undefined || seen.occurrences > 1) &&
    waited >= policy.graceMs &&
    (sinceNotified === null || sinceNotified >= policy.repeatMs)

  return { book: { ...book, [kind]: seen }, notify, seen }
}

const markNotified = (book: AlertBook, kind: AlertKind, at: Date): AlertBook => {
  const known = book[kind]

  if (known === undefined) {
    return book
  }

  return { ...book, [kind]: { ...known, lastNotifiedAt: at.toISOString() } }
}

const noteHealthy = (book: AlertBook, kind: AlertKind, now: Date): HealthyDecision => {
  const known = book[kind]

  if (known === undefined) {
    return { book, recovered: false, record: null }
  }

  const { confirmWithinMs } = POLICIES[kind]
  const age = now.getTime() - Date.parse(known.firstSeenAt)

  if (known.lastNotifiedAt === null && confirmWithinMs !== undefined && age < confirmWithinMs) {
    return { book, recovered: false, record: null }
  }

  return { book: withoutKind(book, kind), recovered: known.lastNotifiedAt !== null, record: known }
}

export type { AlertBook, AlertKind, AlertRecord }
export { ALERT_KINDS, degradedReasons, HOUR_MS, markNotified, noteFailing, noteHealthy, POLICIES }
