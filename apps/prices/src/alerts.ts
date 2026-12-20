import {
  asArray,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  describeError,
  parseJson,
} from '@portfolio/shared'
import {
  ALERT_KINDS,
  type AlertBook,
  type AlertKind,
  type AlertRecord,
  DEGRADED_WINDOW_SIZE,
  degradedReasons,
  HOUR_MS,
  markNotified,
  noteFailing,
  noteHealthy,
  POLICIES,
} from './alertPolicy'
import type { ChoreOutcome } from './housekeeping'
import { log } from './log'
import { sendAlertMail } from './mail'
import type { RunSummary } from './run'
import { describeTimings } from './stageClock'
import type { UnpricedSymbol } from './stages'

const STATE_KEY = 'state/alerts.json'

const ERRORS_IN_MAIL = 10

const TAIL = 'wrangler tail --name portfolio-prices'

const LOG_DOC = 'docs/operations.md#diagnosing-a-failing-symbol'

const unpricedLine = (entry: UnpricedSymbol): string =>
  `  - ${entry.symbol}${entry.neverPriced ? ' (never priced)' : ''}: ${entry.reason}`

const readRecord = (value: unknown): AlertRecord | undefined => {
  const record = asRecord(value)
  const firstSeenAt = asNonEmptyString(record?.['firstSeenAt'])

  if (firstSeenAt === undefined) {
    return undefined
  }

  return {
    firstSeenAt,
    lastNotifiedAt: asNonEmptyString(record?.['lastNotifiedAt']) ?? null,
    occurrences: asFiniteNumber(record?.['occurrences']) ?? 1,
  }
}

const readRecentDegraded = (value: unknown): readonly boolean[] | undefined => {
  const items = asArray(value)

  if (items === undefined) {
    return undefined
  }

  const flags = items
    .filter((item): item is boolean => typeof item === 'boolean')
    .slice(-DEGRADED_WINDOW_SIZE)

  return flags.some(Boolean) ? flags : undefined
}

const readBook = async (bucket: R2Bucket): Promise<AlertBook> => {
  const object = await bucket.get(STATE_KEY)

  if (object === null) {
    return {}
  }

  const payload = asRecord(parseJson(await object.text()))
  const book: Partial<Record<AlertKind, AlertRecord>> & { recentDegraded?: readonly boolean[] } = {}

  for (const kind of ALERT_KINDS) {
    const record = readRecord(payload?.[kind])

    if (record !== undefined) {
      book[kind] = record
    }
  }

  const recentDegraded = readRecentDegraded(payload?.['recentDegraded'])

  if (recentDegraded !== undefined) {
    book.recentDegraded = recentDegraded
  }

  return book
}

const writeBook = async (bucket: R2Bucket, book: AlertBook): Promise<void> => {
  await bucket.put(STATE_KEY, JSON.stringify(book), {
    httpMetadata: { contentType: 'application/json' },
  })
}

const footer = (kind: AlertKind, record: AlertRecord): readonly string[] => [
  '',
  `first seen ${record.firstSeenAt} — ${record.occurrences} occurrence(s) since.`,
  `While this lasts you will hear about it at most every ${POLICIES[kind].repeatMs / HOUR_MS}h.`,
  'A run that clears it sends one recovery notice and then silence.',
]

const raise = async (
  env: Env,
  book: AlertBook,
  kind: AlertKind,
  mail: { readonly subject: string; readonly lines: readonly string[] },
): Promise<void> => {
  const at = new Date()
  const decision = noteFailing(book, kind, at)

  await writeBook(env.OPS, decision.book)

  if (!decision.notify) {
    log('info', 'alert withheld', { kind, occurrences: decision.seen.occurrences })

    return
  }

  await sendAlertMail(env, {
    subject: mail.subject,
    lines: [...mail.lines, ...footer(kind, decision.seen)],
  })
  await writeBook(env.OPS, markNotified(decision.book, kind, at))
  log('info', 'alert sent', { kind, subject: mail.subject })
}

const clear = async (
  env: Env,
  book: AlertBook,
  kind: AlertKind,
  lines: readonly string[],
): Promise<AlertBook> => {
  const decision = noteHealthy(book, kind, new Date())
  const changed = JSON.stringify(book) !== JSON.stringify(decision.book)

  if (!changed && decision.record === null) {
    return book
  }

  await writeBook(env.OPS, decision.book)

  if (!decision.recovered || decision.record === null) {
    return decision.book
  }

  await sendAlertMail(env, {
    subject: `recovered — ${kind}`,
    lines: [...lines, '', `The condition was first seen ${decision.record.firstSeenAt}.`],
  })
  log('info', 'recovery sent', { kind })

  return decision.book
}

const guarded = async (what: string, deliver: () => Promise<void>): Promise<void> => {
  try {
    await deliver()
  } catch (error) {
    log('error', 'the alert could not be delivered', { what, error: describeError(error) })
  }
}

const runFailureBody = (message: string): readonly string[] => [
  'The scheduled price refresh threw. Nothing was written for this tick.',
  '',
  `error: ${message}`,
  '',
  'Where to look:',
  `  ${TAIL}`,
  `  price-fetch-log rows with symbol "RUN cron" — ${LOG_DOC}`,
]

const runDegradedBody = (summary: RunSummary): readonly string[] => [
  'The scheduled price refresh finished, but not cleanly.',
  '',
  ...degradedReasons(summary).map((reason) => `  - ${reason}`),
  ...(summary.unpricedHeld.length === 0
    ? []
    : [
        '',
        'held symbols no source could price, with every source attempt:',
        ...summary.unpricedHeld.map(unpricedLine),
      ]),
  '',
  `run ${summary.startedAt} (${summary.durationMs} ms) over ${summary.tenants} tenant(s)`,
  `stage timings: ${describeTimings(summary.timings)}`,
  `snapshots ${summary.snapshotDate}: ${summary.snapshotsWritten} written, ${summary.snapshotsKept} kept, ${summary.snapshotsSkipped} unreadable, ${summary.snapshotsFailed} failed`,
  `quotes: ${summary.quotesResolved} resolved, ${summary.quotesFailed} failed, ${summary.symbolsNeverResolved} never resolved (not an alert condition), ${summary.quotesRejected} rejected, ${summary.watchedFailed} watch-only symbols unpriced`,
  `holdings: ${summary.staleCount} stale, ${summary.unvaluedCount} unvalued (totals across tenants)`,
  ...(summary.errors.length === 0
    ? []
    : ['', 'errors:', ...summary.errors.slice(0, ERRORS_IN_MAIL).map((entry) => `  - ${entry}`)]),
  '',
  'Where to look:',
  `  ${TAIL}`,
  `  price-fetch-log, newest failures first — ${LOG_DOC}`,
]

const describeChoreFailure = (outcome: ChoreOutcome): string => {
  const statusLabel = outcome.status === null ? 'error' : `HTTP ${outcome.status}`
  const detail =
    typeof outcome.result === 'string' ? outcome.result : JSON.stringify(outcome.result)

  return `  - ${outcome.chore} (${statusLabel}): ${detail}`
}

const housekeepingFailureBody = (failures: readonly ChoreOutcome[]): readonly string[] => [
  'The daily housekeeping cron did not complete cleanly.',
  '',
  ...failures.map(describeChoreFailure),
  '',
  'Where to look:',
  `  ${TAIL}`,
]

const reportHousekeepingFailure = (env: Env, failures: readonly ChoreOutcome[]): Promise<void> =>
  guarded('housekeeping-failed', async () =>
    raise(env, await readBook(env.OPS), 'housekeeping-failed', {
      subject: 'daily housekeeping failed',
      lines: housekeepingFailureBody(failures),
    }),
  )

const clearHousekeepingFailure = (env: Env): Promise<void> =>
  guarded('housekeeping-failed', async () => {
    await clear(env, await readBook(env.OPS), 'housekeeping-failed', [
      'Daily housekeeping completed cleanly again.',
    ])
  })

const reportRunFailure = (env: Env, message: string): Promise<void> =>
  guarded('run-failed', async () =>
    raise(env, await readBook(env.OPS), 'run-failed', {
      subject: 'the price cron aborted',
      lines: runFailureBody(message),
    }),
  )

const reviewRun = (env: Env, summary: RunSummary): Promise<void> =>
  guarded('run-degraded', async () => {
    const book = await clear(env, await readBook(env.OPS), 'run-failed', [
      'A scheduled price refresh completed again.',
    ])

    if (degradedReasons(summary).length === 0) {
      await clear(env, book, 'run-degraded', ['The price refresh is running clean again.'])

      return
    }

    await raise(env, book, 'run-degraded', {
      subject: 'the price cron is running degraded',
      lines: runDegradedBody(summary),
    })
  })

export {
  clearHousekeepingFailure,
  readBook,
  reportHousekeepingFailure,
  reportRunFailure,
  reviewRun,
}
