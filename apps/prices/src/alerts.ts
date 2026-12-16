import {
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
  degradedReasons,
  HOUR_MS,
  markNotified,
  noteFailing,
  noteHealthy,
  POLICIES,
} from './alertPolicy'
import type { BackupSummary } from './backup'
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

const readBook = async (bucket: R2Bucket): Promise<AlertBook> => {
  const object = await bucket.get(STATE_KEY)

  if (object === null) {
    return {}
  }

  const payload = asRecord(parseJson(await object.text()))
  const book: AlertBook = {}

  for (const kind of ALERT_KINDS) {
    const record = readRecord(payload?.[kind])

    if (record !== undefined) {
      book[kind] = record
    }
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

  await writeBook(env.BACKUPS, decision.book)

  if (!decision.notify) {
    log('info', 'alert withheld', { kind, occurrences: decision.seen.occurrences })

    return
  }

  await sendAlertMail(env, {
    subject: mail.subject,
    lines: [...mail.lines, ...footer(kind, decision.seen)],
  })
  await writeBook(env.BACKUPS, markNotified(decision.book, kind, at))
  log('info', 'alert sent', { kind, subject: mail.subject })
}

const clear = async (
  env: Env,
  book: AlertBook,
  kind: AlertKind,
  lines: readonly string[],
): Promise<AlertBook> => {
  const decision = noteHealthy(book, kind, new Date())

  if (decision.record === null) {
    return book
  }

  await writeBook(env.BACKUPS, decision.book)

  if (!decision.recovered) {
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

const backupFailureBody = (message: string): readonly string[] => [
  'The nightly D1 export to R2 failed. No new off-site copy was taken.',
  '',
  `error: ${message}`,
  '',
  'D1 Time Travel still covers the last 30 days at minute granularity, so this is',
  'not yet a data-loss situation — but it is the only thing standing between you',
  'and one, so fix it before the window matters.',
  '',
  'Where to look:',
  `  ${TAIL}`,
  '  docs/operations.md#backups-and-restore',
]

const reportRunFailure = (env: Env, message: string): Promise<void> =>
  guarded('run-failed', async () =>
    raise(env, await readBook(env.BACKUPS), 'run-failed', {
      subject: 'the price cron aborted',
      lines: runFailureBody(message),
    }),
  )

const reviewRun = (env: Env, summary: RunSummary): Promise<void> =>
  guarded('run-degraded', async () => {
    const book = await clear(env, await readBook(env.BACKUPS), 'run-failed', [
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

const reportBackupFailure = (env: Env, message: string): Promise<void> =>
  guarded('backup-failed', async () =>
    raise(env, await readBook(env.BACKUPS), 'backup-failed', {
      subject: 'the nightly D1 backup failed',
      lines: backupFailureBody(message),
    }),
  )

const reportBackupSuccess = (env: Env, summary: BackupSummary): Promise<void> =>
  guarded('backup-failed', async () => {
    await clear(env, await readBook(env.BACKUPS), 'backup-failed', [
      `The D1 backup succeeded again: ${summary.key} (${summary.bytes} bytes).`,
    ])
  })

export { readBook, reportBackupFailure, reportBackupSuccess, reportRunFailure, reviewRun }
