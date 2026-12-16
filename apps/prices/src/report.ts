import { ATTEMPT_SEPARATOR } from '@portfolio/shared/quotes'
import type { AlertBook } from './alertPolicy'
import type { FetchLogDoc } from './cmsTypes'
import { FX_LOG_PREFIX } from './fxStage'
import { SERVICE_NAME } from './log'
import { RUN_ABORTED_PREFIX, RUN_LOG_PREFIX } from './run'
import { SNAPSHOT_LOG_PREFIX } from './snapshot'
import { isoDateOf } from './time'

const RUN_PREFIX = `${RUN_LOG_PREFIX} `

const FX_PREFIX = `${FX_LOG_PREFIX} `

const SNAPSHOT_PREFIX = `${SNAPSHOT_LOG_PREFIX} `

const CLAUSE_SEPARATOR = ' — '

const ERROR_EXCERPT = 120

const ATTEMPT =
  /^([\w.-]+): (unsupported|network|http|parse|no-price|unknown-currency|no-rates): (.*)$/

const STATUS = /(?:answered|failed with) (\d{3})\b/

const CMS_CALL = /^(GET|POST|PATCH|DELETE) ([^?\s]+)\S* failed with (\d{3})\b/

const THREW_IN = / \(threw in ([^;)]+)[;)].*$/s

const TIMEOUT = /did not answer within|aborted due to timeout|TimeoutError/

const CMS_WRITE_CLAUSES: ReadonlySet<string> = new Set(['write rejected', 'confirmation rejected'])

type Tally = Readonly<Record<string, number>>

type Counts = Map<string, number>

interface ReportWindow {
  readonly from: string
  readonly to: string
}

interface AbortGroup {
  readonly total: number
  readonly byTrigger: Tally
  readonly byStage: Tally
  readonly byError: Tally
  readonly byMinute: Tally
}

interface FailureGroup {
  readonly symbol: string
  readonly rows: number
  readonly firstAt: string
  readonly lastAt: string
  readonly byDay: Tally
  readonly bySource: Readonly<Record<string, Tally>>
}

interface SnapshotGroup {
  readonly date: string
  readonly rows: number
  readonly firstAt: string
  readonly lastAt: string
  readonly messages: Tally
}

interface WeeklyReport {
  readonly service: string
  readonly generatedAt: string
  readonly window: ReportWindow
  readonly failedRows: number
  readonly aborts: AbortGroup
  readonly symbols: readonly FailureGroup[]
  readonly fx: readonly FailureGroup[]
  readonly snapshots: readonly SnapshotGroup[]
  readonly timeoutsByMinute: Tally
  readonly alerts: AlertBook
}

interface Classified {
  readonly source: string
  readonly cause: string
}

interface FailureGroups {
  readonly groups: readonly FailureGroup[]
  readonly timeoutsByMinute: Counts
}

const count = (counts: Counts, key: string, by = 1): void => {
  counts.set(key, (counts.get(key) ?? 0) + by)
}

const byKey = <T>([left]: readonly [string, T], [right]: readonly [string, T]): number =>
  left.localeCompare(right)

const tallyOf = (counts: Counts): Tally => Object.fromEntries([...counts].sort(byKey))

const groupBy = (
  rows: readonly FetchLogDoc[],
  keyOf: (row: FetchLogDoc) => string,
): Map<string, FetchLogDoc[]> => {
  const groups = new Map<string, FetchLogDoc[]>()

  for (const row of rows) {
    const key = keyOf(row)
    const own = groups.get(key)

    if (own === undefined) {
      groups.set(key, [row])
    } else {
      own.push(row)
    }
  }

  return groups
}

const minuteOf = (at: string): string => `:${at.slice(14, 16)}`

const causeOf = (detail: string, fallback: string): string => {
  const status = STATUS.exec(detail)?.[1]

  if (status !== undefined) {
    return `http ${status}`
  }

  return TIMEOUT.test(detail) ? 'timeout' : fallback
}

const parseAttempt = (segment: string): Classified | null => {
  const match = ATTEMPT.exec(segment)

  if (match === null) {
    return null
  }

  const [, source = '', kind = '', detail = ''] = match

  return { source, cause: causeOf(detail, kind) }
}

const parseAttempts = (message: string): readonly Classified[] | null => {
  const segments = message.split(ATTEMPT_SEPARATOR)
  const parsed = segments.map(parseAttempt)

  if (parsed.every((attempt) => attempt === null)) {
    return null
  }

  return parsed.map(
    (attempt, index) =>
      attempt ?? { source: segments[index]?.split(': ')[0] ?? '', cause: 'other' },
  )
}

const rowCause = (message: string): string => {
  const at = message.indexOf(CLAUSE_SEPARATOR)

  if (at < 0) {
    return 'other'
  }

  const clause = message.slice(0, at)

  return CMS_WRITE_CLAUSES.has(clause)
    ? `${clause}: ${causeOf(message.slice(at + CLAUSE_SEPARATOR.length), 'other')}`
    : clause
}

const classify = (row: FetchLogDoc): readonly Classified[] =>
  parseAttempts(row.message) ?? [{ source: row.source, cause: rowCause(row.message) }]

const abortError = (error: string): string => {
  const call = CMS_CALL.exec(error)

  if (call !== null) {
    return `${call[1]} ${call[2]} ${call[3]}`
  }

  return TIMEOUT.test(error) ? 'timeout' : error.slice(0, ERROR_EXCERPT)
}

const groupAborts = (rows: readonly FetchLogDoc[]): AbortGroup => {
  const byTrigger: Counts = new Map()
  const byStage: Counts = new Map()
  const byError: Counts = new Map()
  const byMinute: Counts = new Map()

  for (const row of rows) {
    const body = row.message.slice(RUN_ABORTED_PREFIX.length)
    const threw = THREW_IN.exec(body)

    count(byTrigger, row.symbol.slice(RUN_PREFIX.length))
    count(byStage, threw?.[1] ?? 'unknown')
    count(byError, abortError(threw === null ? body : body.slice(0, threw.index)))
    count(byMinute, minuteOf(row.at))
  }

  return {
    total: rows.length,
    byTrigger: tallyOf(byTrigger),
    byStage: tallyOf(byStage),
    byError: tallyOf(byError),
    byMinute: tallyOf(byMinute),
  }
}

const groupOne = (symbol: string, own: readonly FetchLogDoc[], timeouts: Counts): FailureGroup => {
  const byDay: Counts = new Map()
  const bySource = new Map<string, Counts>()

  for (const row of own) {
    const attempts = classify(row)

    count(byDay, isoDateOf(row.at))

    for (const attempt of attempts) {
      const counts = bySource.get(attempt.source) ?? new Map<string, number>()

      count(counts, attempt.cause)
      bySource.set(attempt.source, counts)
    }

    if (attempts.some((attempt) => attempt.cause.endsWith('timeout'))) {
      count(timeouts, minuteOf(row.at))
    }
  }

  return {
    symbol,
    rows: own.length,
    firstAt: own[0]?.at ?? '',
    lastAt: own.at(-1)?.at ?? '',
    byDay: tallyOf(byDay),
    bySource: Object.fromEntries(
      [...bySource].sort(byKey).map(([source, counts]) => [source, tallyOf(counts)]),
    ),
  }
}

const groupFailures = (rows: readonly FetchLogDoc[]): FailureGroups => {
  const timeoutsByMinute: Counts = new Map()
  const groups = [...groupBy(rows, (row) => row.symbol)].map(([symbol, own]) =>
    groupOne(symbol, own, timeoutsByMinute),
  )

  return {
    groups: groups.sort(
      (left, right) => right.rows - left.rows || left.symbol.localeCompare(right.symbol),
    ),
    timeoutsByMinute,
  }
}

const groupSnapshots = (rows: readonly FetchLogDoc[]): readonly SnapshotGroup[] =>
  [...groupBy(rows, (row) => isoDateOf(row.symbol.slice(SNAPSHOT_PREFIX.length)))]
    .sort(byKey)
    .map(([date, own]) => {
      const messages: Counts = new Map()

      for (const row of own) {
        count(messages, row.message)
      }

      return {
        date,
        rows: own.length,
        firstAt: own[0]?.at ?? '',
        lastAt: own.at(-1)?.at ?? '',
        messages: tallyOf(messages),
      }
    })

const mergeCounts = (...all: readonly Counts[]): Counts => {
  const merged: Counts = new Map()

  for (const counts of all) {
    for (const [key, value] of counts) {
      count(merged, key, value)
    }
  }

  return merged
}

const buildWeeklyReport = (
  rows: readonly FetchLogDoc[],
  alerts: AlertBook,
  window: ReportWindow,
  generatedAt: Date,
): WeeklyReport => {
  const aborts: FetchLogDoc[] = []
  const fx: FetchLogDoc[] = []
  const snapshots: FetchLogDoc[] = []
  const symbols: FetchLogDoc[] = []

  for (const row of rows) {
    if (row.symbol.startsWith(RUN_PREFIX)) {
      aborts.push(row)
    } else if (row.symbol.startsWith(FX_PREFIX)) {
      fx.push(row)
    } else if (row.symbol.startsWith(SNAPSHOT_PREFIX)) {
      snapshots.push(row)
    } else {
      symbols.push(row)
    }
  }

  const symbolGroups = groupFailures(symbols)
  const fxGroups = groupFailures(fx)

  return {
    service: SERVICE_NAME,
    generatedAt: generatedAt.toISOString(),
    window,
    failedRows: rows.length,
    aborts: groupAborts(aborts),
    symbols: symbolGroups.groups,
    fx: fxGroups.groups,
    snapshots: groupSnapshots(snapshots),
    timeoutsByMinute: tallyOf(
      mergeCounts(symbolGroups.timeoutsByMinute, fxGroups.timeoutsByMinute),
    ),
    alerts,
  }
}

export type { AbortGroup, FailureGroup, ReportWindow, SnapshotGroup, WeeklyReport }
export { buildWeeklyReport }
