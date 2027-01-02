import { describeError } from '@portfolio/shared'
import { keepCursors, rollbackAlertCursors, settleCursors, type TenantCursors } from './alertCursor'
import { keepRetries, settleRetries } from './alertRetry'
import { symbolsNeedingCloses } from './alertsEval'
import type { CmsClient } from './cms'
import { createCmsClient } from './cms'
import type { FetchLogInput } from './cmsInputs'
import { recordMalformedMarket } from './cmsQuery'
import type { PriceDoc } from './cmsTypes'
import { fxConfirmWindows, priceConfirmWindows } from './confirm'
import { currenciesByBase, settleSharedFx } from './fxStage'
import { collectHeldSymbols, planSymbols, settleLatestMarket, settleQuotes } from './lookup'
import { toNetWorthFxRate } from './mapping'
import { mapLimited } from './pool'
import { backedOffSymbols, keepBackoff, settleBackoff, updateBackoff } from './quoteBackoff'
import {
  keepScheduleAttempts,
  type ScheduleAttempts,
  settleScheduleAttempts,
  updateScheduleAttempts,
} from './scheduleState'
import { requireSecret } from './secrets'
import {
  describeTimings,
  STAGE_LABELS,
  type StageClock,
  type StageTimings,
  startStageClock,
} from './stageClock'
import {
  mergePriceStages,
  type PriceStageResult,
  storePrices,
  type UnpricedSymbol,
  writeFetchLog,
} from './stages'
import { forgetSummaries, readSentSummaries } from './summaryMail'
import {
  gatherTenants,
  runTenant,
  type SharedPrices,
  subjectsOf,
  type TenantSummary,
  type TenantWork,
} from './tenantRun'
import { startOfUtcDayIso } from './time'

type RunTrigger = 'cron' | 'manual' | 'member'

const RUN_DEADLINE_MS = 60_000

const TICK_INTERVAL_MS = 15 * 60_000

const REUSE_WITHIN_MS = 120_000

const TENANT_CONCURRENCY = 3

const RUN_LOG_PREFIX = 'RUN'

const RUN_ABORTED_PREFIX = 'the run aborted — '

const MS_PER_SECOND = 1000

const WRITTEN_ACTIONS: ReadonlySet<string> = new Set(['created', 'updated'])

const KEPT_ACTIONS: ReadonlySet<string> = new Set(['kept-stored'])

const SKIPPED_ACTIONS: ReadonlySet<string> = new Set(['skipped-unreadable'])

const FAILED_ACTIONS: ReadonlySet<string> = new Set(['failed'])

interface RunSummary {
  readonly trigger: RunTrigger
  readonly startedAt: string
  readonly finishedAt: string
  readonly durationMs: number
  readonly timings: StageTimings
  readonly tenants: number
  readonly symbols: readonly string[]
  readonly heldSymbols: readonly string[]
  readonly deferredHeldCount: number
  readonly quotesResolved: number
  readonly quotesFailed: number
  readonly symbolsNeverResolved: number
  readonly unpricedHeld: readonly UnpricedSymbol[]
  readonly watchedFailed: number
  readonly quotesRejected: number
  readonly pricesWritten: number
  readonly pricesConfirmed: number
  readonly fxWritten: number
  readonly fxConfirmed: number
  readonly snapshotDate: string
  readonly snapshotsWritten: number
  readonly snapshotsKept: number
  readonly snapshotsSkipped: number
  readonly snapshotsFailed: number
  readonly staleCount: number
  readonly unvaluedCount: number
  readonly alertsFired: number
  readonly alertsMailed: number
  readonly alertsPushed: number
  readonly partial: boolean
  readonly errors: readonly string[]
  readonly perTenant: readonly TenantSummary[]
}

const sum = (rows: readonly TenantSummary[], of: (row: TenantSummary) => number): number =>
  rows.reduce((total, row) => total + of(row), 0)

const countAction = (rows: readonly TenantSummary[], actions: ReadonlySet<string>): number =>
  rows.filter((row) => actions.has(row.snapshotAction)).length

interface ClosesRead {
  readonly closes: ReadonlyMap<string, PriceDoc>
  readonly ok: boolean
}

const settleCloses = async (
  cms: CmsClient,
  works: readonly TenantWork[],
  before: string,
  errors: string[],
): Promise<ClosesRead> => {
  const symbols = [
    ...new Set(works.flatMap((work) => symbolsNeedingCloses(work.alerts, subjectsOf(work)))),
  ]

  if (symbols.length === 0) {
    return { closes: new Map<string, PriceDoc>(), ok: true }
  }

  try {
    return { closes: await cms.listPreviousCloses(symbols, before), ok: true }
  } catch (error) {
    errors.push(`previous-close lookup: ${describeError(error)}`)

    return { closes: new Map<string, PriceDoc>(), ok: false }
  }
}

// When this isolate last had an answer per symbol. A stored row's checkedAt moves only when a
// run writes or re-confirms it, and an agreeing answer inside the confirm window does neither.
const answeredAt = new Map<string, number>()

const forgetOldAnswers = (at: Date): void => {
  for (const [known, when] of answeredAt) {
    if (at.getTime() - when >= REUSE_WITHIN_MS) {
      answeredAt.delete(known)
    }
  }
}

const checkedAtOf = (prices: ReadonlyMap<string, PriceDoc>): ReadonlyMap<string, string> =>
  new Map([...prices].map(([symbol, doc]) => [symbol, doc.checkedAt]))

// A member's run leaves out a quote some run had answered in the last two minutes: a second
// press, or a symbol another member just refreshed, costs no upstream request.
const dueForQuote = (
  owner: number | null,
  lastCheckedAt: ReadonlyMap<string, string>,
  at: Date,
): ((symbol: string) => boolean) => {
  if (owner === null) {
    return () => true
  }

  return (symbol) => {
    const stored = Date.parse(lastCheckedAt.get(symbol) ?? '')
    const checked = Math.max(Number.isNaN(stored) ? 0 : stored, answeredAt.get(symbol) ?? 0)

    return at.getTime() - checked >= REUSE_WITHIN_MS
  }
}

const refreshWithin = async (
  env: Env,
  trigger: RunTrigger,
  deadlineMs: number,
  owner: number | null,
  clock: StageClock,
): Promise<RunSummary> => {
  const startedAt = new Date()
  const apiKey = requireSecret(env.AGENT_API_KEY, 'AGENT_API_KEY')

  requireSecret(env.REFRESH_TOKEN, 'REFRESH_TOKEN')

  const deadline = AbortSignal.timeout(deadlineMs)
  const errors: string[] = []
  const cms = createCmsClient(env.CMS, apiKey, deadline)
  const closing = createCmsClient(env.CMS, apiKey)
  const snapshotDate = startOfUtcDayIso(startedAt)
  const retriesRead = settleRetries(env.OPS, owner, errors)
  const cursorsRead = settleCursors(env.OPS, owner, errors)
  const backoffRead = settleBackoff(env.OPS, errors)
  const summariesRead = trigger === 'cron' ? readSentSummaries(env.OPS, errors) : null
  const scheduleRead =
    owner === null
      ? settleScheduleAttempts(env.OPS, errors)
      : Promise.resolve<ScheduleAttempts>(new Map())
  const works = await clock.time('gatherMs', async () => {
    const tenants = await cms.listUserSettings(owner)

    if (tenants.length === 0) {
      throw new Error(
        owner === null
          ? 'no active member has a readable user-settings row — check the owner status and that the agent can read users'
          : `member ${String(owner)} has no readable user-settings row`,
      )
    }

    return gatherTenants(cms, tenants)
  })
  const [priorBackoff, priorSchedule] = await Promise.all([backoffRead, scheduleRead])
  const backedOff = backedOffSymbols(priorBackoff, startedAt)
  const allHeldSymbols = collectHeldSymbols(works)
  const resolvedSymbols = new Set<string>()
  const attemptedSymbols = new Set<string>()
  const { latestPrices, storedFx, planned, priceStage, closesRead } = await clock.time(
    'quotesMs',
    async () => {
      const closesPromise = settleCloses(cms, works, snapshotDate, errors)
      const heldMarket = await cms.latestMarket(allHeldSymbols).catch((error: unknown) => {
        // Without the stored rows every quote would look like a first one: no magnitude guard,
        // no confirmation, and a snapshot valued on nothing. Stop before anything is written.
        throw new Error(`stored market lookup: ${describeError(error)}`, { cause: error })
      })

      recordMalformedMarket(heldMarket, errors)

      const heldLatest = heldMarket.prices
      const storedFxRates = heldMarket.fxRates.map((doc) => toNetWorthFxRate(doc.base, doc))
      const lastCheckedAt = checkedAtOf(heldLatest)
      const plan = planSymbols(works, {
        backedOff,
        lastCheckedAt,
        lastAttemptedAt: priorSchedule,
        startOffset: Math.floor(startedAt.getTime() / TICK_INTERVAL_MS),
      })
      const held = new Set(plan.allHeldSymbols)
      const confirmWindows = priceConfirmWindows(works)
      const batches: PriceStageResult[] = []

      const settleAndStore = async (
        targets: readonly string[],
        reference: ReadonlyMap<string, PriceDoc>,
        quarantined: ReadonlySet<string>,
      ): Promise<void> => {
        if (targets.length === 0 || deadline.aborted) {
          return
        }

        await settleQuotes(
          targets,
          async (batchOutcomes) => {
            const batch = await storePrices(
              deadline.aborted ? closing : cms,
              batchOutcomes,
              reference,
              startedAt,
              held,
              confirmWindows,
              storedFxRates,
              quarantined,
            )

            batches.push(batch)

            for (const outcome of batchOutcomes) {
              attemptedSymbols.add(outcome.symbol)
            }

            for (const symbol of batch.fresh.keys()) {
              resolvedSymbols.add(symbol)
              answeredAt.set(symbol, startedAt.getTime())
            }
          },
          {
            deadline,
            onAttemptStart: (symbol) => {
              attemptedSymbols.add(symbol)
            },
          },
        )
      }

      // Resolve and persist scheduled holdings BEFORE touching watchlist stored-price lookups so
      // partially populated watchlists can never delay or starve held-symbol refreshes.
      forgetOldAnswers(startedAt)
      await settleAndStore(
        plan.heldSymbols.filter(dueForQuote(owner, lastCheckedAt, startedAt)),
        heldLatest,
        heldMarket.malformedSymbols,
      )

      const watchedOnly = plan.watchedSymbols.filter(
        (symbol) => !heldLatest.has(symbol) && !heldMarket.malformedSymbols.has(symbol),
      )
      const watchedMarket =
        watchedOnly.length > 0 && !deadline.aborted
          ? await settleLatestMarket(cms, watchedOnly, errors, { rates: false })
          : null
      const latest = new Map<string, PriceDoc>([...heldLatest, ...(watchedMarket?.prices ?? [])])
      const allQuarantined = new Set<string>([
        ...heldMarket.malformedSymbols,
        ...(watchedMarket?.malformedSymbols ?? []),
      ])

      if (watchedOnly.length === 0 || watchedMarket !== null) {
        await settleAndStore(
          plan.watchedSymbols.filter(dueForQuote(owner, checkedAtOf(latest), startedAt)),
          latest,
          allQuarantined,
        )
      }

      const previousCloses = await closesPromise

      return {
        latestPrices: latest,
        storedFx: heldMarket.fxRates,
        planned: plan,
        priceStage: mergePriceStages(batches, latest),
        closesRead: previousCloses,
      }
    },
  )
  const { heldSymbols, symbols } = planned
  const held = new Set(planned.allHeldSymbols)

  errors.push(...priceStage.errors)

  // Fleet-global backoff and schedule state belong to fleet runs: on a member run `held` holds
  // only that member's positions, so a member refresh reads backoff without mutating it.
  if (owner === null) {
    const failedWatched = priceStage.unresolved.filter((symbol) => !held.has(symbol))
    const nextBackoff = updateBackoff(priorBackoff, resolvedSymbols, failedWatched, startedAt)

    await Promise.all([
      keepBackoff(env.OPS, priorBackoff, nextBackoff, errors),
      keepScheduleAttempts(
        env.OPS,
        priorSchedule,
        updateScheduleAttempts(priorSchedule, attemptedSymbols, startedAt),
        errors,
      ),
    ])
  }

  const fx = await clock.time('fxMs', () =>
    settleSharedFx(
      cms,
      currenciesByBase(works, priceStage.prices),
      storedFx,
      deadline,
      startedAt,
      fxConfirmWindows(works),
    ),
  )

  errors.push(...fx.errors)

  const summaries = await summariesRead
  const shared: SharedPrices = {
    prices: priceStage.prices,
    fresh: priceStage.fresh,
    splits: priceStage.splits,
    previous: latestPrices,
    closes: closesRead.closes,
    closesReadable: closesRead.ok,
    unresolved: new Set(priceStage.unresolved),
    neverResolved: new Set(priceStage.neverResolved),
    fxRates: fx.rates,
    startedAt,
    snapshotDate,
    ...(summaries === null ? {} : { summaries }),
  }
  const [owed, priorCursors] = await Promise.all([retriesRead, cursorsRead])
  const outcomes = await clock.time('tenantsMs', () =>
    mapLimited(works, TENANT_CONCURRENCY, (work) =>
      runTenant(
        env,
        closing,
        work,
        shared,
        owed.entries.get(work.settings.owner),
        priorCursors.cursors.get(work.settings.owner),
      ),
    ),
  )
  const failedRetryOwners = await keepRetries(
    env.OPS,
    owed,
    outcomes.flatMap((outcome) => outcome.pending),
    errors,
  )
  const nextCursors = new Map<number, TenantCursors>(
    outcomes.map((outcome) => [
      outcome.summary.owner,
      failedRetryOwners.has(outcome.summary.owner)
        ? rollbackAlertCursors(
            outcome.cursors,
            outcome.baselineCursors,
            new Set(outcome.pending.map((firing) => firing.alert)),
          )
        : outcome.cursors,
    ]),
  )

  await keepCursors(env.OPS, priorCursors, nextCursors, errors)

  if (summaries !== null) {
    await forgetSummaries(env.OPS, summaries, works, errors)
  }

  const perTenant = outcomes.map((outcome) => outcome.summary)
  const logs: FetchLogInput[] = [
    ...priceStage.logs,
    ...fx.logs,
    ...outcomes.flatMap((outcome) => outcome.logs),
  ]

  if (deadline.aborted) {
    errors.push(
      `the ${deadlineMs / MS_PER_SECOND}s run deadline passed — the remaining network stages were skipped and this snapshot is partial`,
    )
  }

  for (const tenant of perTenant) {
    errors.push(...tenant.errors.map((entry) => `tenant ${tenant.owner}: ${entry}`))
  }

  await clock.time('fetchLogMs', () => writeFetchLog(closing, logs, errors))

  const finishedAt = new Date()

  return {
    trigger,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    timings: clock.timings(),
    tenants: perTenant.length,
    symbols,
    heldSymbols,
    deferredHeldCount: planned.deferredHeldCount,
    quotesResolved: priceStage.resolved,
    quotesFailed: priceStage.failed,
    symbolsNeverResolved: priceStage.heldNeverResolved,
    unpricedHeld: priceStage.unpricedHeld,
    watchedFailed: priceStage.watchedFailed,
    quotesRejected: priceStage.rejected,
    pricesWritten: priceStage.written,
    pricesConfirmed: priceStage.confirmed,
    fxWritten: fx.written,
    fxConfirmed: fx.confirmed,
    snapshotDate,
    snapshotsWritten: countAction(perTenant, WRITTEN_ACTIONS),
    snapshotsKept: countAction(perTenant, KEPT_ACTIONS),
    snapshotsSkipped: countAction(perTenant, SKIPPED_ACTIONS),
    snapshotsFailed: countAction(perTenant, FAILED_ACTIONS),
    staleCount: sum(perTenant, (row) => row.staleCount),
    unvaluedCount: sum(perTenant, (row) => row.unvaluedCount),
    alertsFired: sum(perTenant, (row) => row.alertsFired),
    alertsMailed: perTenant.filter((row) => row.alertsMailed).length,
    alertsPushed: sum(perTenant, (row) => row.alertsPushed),
    partial: deadline.aborted,
    errors,
    perTenant,
  }
}

const runRefresh = async (
  env: Env,
  trigger: RunTrigger,
  deadlineMs: number = RUN_DEADLINE_MS,
  owner: number | null = null,
): Promise<RunSummary> => {
  const clock = startStageClock()

  try {
    return await refreshWithin(env, trigger, deadlineMs, owner, clock)
  } catch (error) {
    const stage = clock.failedIn()

    if (stage === null) {
      throw error
    }

    throw new Error(
      `${describeError(error)} (threw in ${STAGE_LABELS[stage]}; ${describeTimings(clock.timings())})`,
      { cause: error },
    )
  }
}

const logRunFailure = async (env: Env, trigger: RunTrigger, message: string): Promise<void> => {
  const apiKey = env.AGENT_API_KEY

  if (apiKey === undefined || apiKey.trim() === '') {
    return
  }

  await createCmsClient(env.CMS, apiKey).logFetch({
    symbol: `${RUN_LOG_PREFIX} ${trigger}`,
    source: 'prices',
    ok: false,
    message: `${RUN_ABORTED_PREFIX}${message}`,
    at: new Date().toISOString(),
  })
}

export type { RunSummary, RunTrigger }
export { logRunFailure, RUN_ABORTED_PREFIX, RUN_LOG_PREFIX, runRefresh }
