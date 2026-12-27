import type { RunSummary } from '../../src/run'
import type { TenantSummary } from '../../src/tenantRun'

const NOW = new Date('2026-08-01T03:07:00.000Z')

const cleanTenant: TenantSummary = {
  owner: 1,
  baseCurrency: 'EUR',
  heldSymbols: ['AAPL', 'VOD.L'],
  watchedSymbols: ['AAPL'],
  quotesFailed: 0,
  symbolsNeverResolved: 0,
  watchedFailed: 0,
  totalValue: 1,
  stale: false,
  staleCount: 0,
  unvaluedCount: 0,
  snapshotAction: 'updated',
  alertsEvaluated: 0,
  alertsFired: 0,
  alertsMailed: false,
  alertsPushed: 0,
  errors: [],
}

const cleanRun: RunSummary = {
  trigger: 'cron',
  startedAt: NOW.toISOString(),
  finishedAt: NOW.toISOString(),
  durationMs: 900,
  timings: { gatherMs: 120, quotesMs: 430, fxMs: 210, tenantsMs: 95, fetchLogMs: 45 },
  tenants: 1,
  symbols: ['AAPL', 'VOD.L'],
  heldSymbols: ['AAPL', 'VOD.L'],
  deferredHeldCount: 0,
  quotesResolved: 2,
  quotesFailed: 0,
  symbolsNeverResolved: 0,
  unpricedHeld: [],
  watchedFailed: 0,
  quotesRejected: 0,
  pricesWritten: 2,
  pricesConfirmed: 0,
  fxWritten: 1,
  fxConfirmed: 0,
  snapshotDate: '2026-08-01T00:00:00.000Z',
  snapshotsWritten: 1,
  snapshotsKept: 0,
  snapshotsSkipped: 0,
  snapshotsFailed: 0,
  staleCount: 0,
  unvaluedCount: 0,
  alertsFired: 0,
  alertsMailed: 0,
  alertsPushed: 0,
  partial: false,
  errors: [],
  perTenant: [cleanTenant],
}

const degradedRun: RunSummary = {
  ...cleanRun,
  quotesFailed: 1,
  quotesResolved: 1,
  unpricedHeld: [
    {
      symbol: 'VOD.L',
      reason: 'yahoo: http: yahoo answered 429 | cnbc: http: cnbc answered 503',
      neverPriced: false,
    },
  ],
}

export { cleanRun, cleanTenant, degradedRun, NOW }
