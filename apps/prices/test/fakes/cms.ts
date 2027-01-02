import {
  type CmsClient,
  CmsError,
  type ConfirmableCollection,
  type ConfirmBatchResult,
} from '../../src/cms'
import type { AlertDoc, AlertEventInput, PushDeviceDoc } from '../../src/cmsAlerts'
import type { FetchLogInput, FxRateInput, PriceInput, SnapshotInput } from '../../src/cmsInputs'
import type {
  FxRateDoc,
  HoldingDoc,
  PriceDoc,
  ResearchDoc,
  SnapshotDoc,
  UserSettingsDoc,
} from '../../src/cmsTypes'

const SNAPSHOT_DATE = '2026-08-01T00:00:00.000Z'

const OWNER = 1

interface Confirmation {
  readonly collection: ConfirmableCollection
  readonly ids: readonly number[]
  readonly checkedAt: string
}

interface FakeCms {
  readonly client: CmsClient
  readonly prices: PriceInput[]
  readonly fxRates: FxRateInput[]
  readonly confirmed: Confirmation[]
  readonly created: SnapshotInput[]
  readonly patched: { readonly id: number; readonly input: SnapshotInput }[]
  readonly logs: FetchLogInput[]
  readonly events: AlertEventInput[]
  readonly fired: { readonly id: number; readonly firedAt: string }[]
  readonly forgotten: number[]
  readonly pruned: { readonly owner: number; readonly firedBefore: string }[]
}

interface FakeOptions {
  readonly snapshot?: SnapshotDoc | null
  readonly failCreateSnapshot?: number
  readonly appearsAfterFailedCreate?: SnapshotDoc
  readonly failCreatePrice?: boolean
  readonly failConfirm?: boolean
  readonly failConfirmCall?: number
  readonly confirmResult?: (ids: readonly number[]) => ConfirmBatchResult
  readonly failCreateAlertEvent?: boolean
  readonly refuseCreateAlertEvent?: boolean
  readonly storedEvents?: readonly AlertEventInput[]
  readonly failMarkAlertFired?: boolean
  readonly failPruneAlertEvents?: boolean
  readonly devices?: readonly PushDeviceDoc[]
  readonly closes?: ReadonlyMap<string, PriceDoc>
}

const holdingDoc = (over: Partial<HoldingDoc> = {}): HoldingDoc => ({
  id: 1,
  name: 'A position',
  account: null,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol: 'AAPL',
  unitMultiplier: null,
  quantity: 1,
  manualValue: null,
  closedAt: null,
  createdAt: null,
  splitDecisions: {},
  splitRatios: {},
  ...over,
})

const researchDoc = (over: Partial<ResearchDoc> = {}): ResearchDoc => ({
  id: 1,
  company: 'A company',
  quoteSymbol: 'AAPL',
  buyZone: null,
  ...over,
})

const settingsDoc = (over: Partial<UserSettingsDoc> = {}): UserSettingsDoc => ({
  owner: OWNER,
  ownerEmail: null,
  emailLanguage: 'en',
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
  targets: null,
  driftPoints: null,
  driftEmail: false,
  timeZone: 'Europe/Bucharest',
  summaryEmail: null,
  ...over,
})

const alertDoc = (over: Partial<AlertDoc> = {}): AlertDoc => ({
  id: 1,
  research: 1,
  holding: null,
  rule: 'enters-buy-zone',
  threshold: null,
  currency: null,
  lastFiredAt: null,
  cooldownHours: 168,
  ...over,
})

const priceDoc = (input: PriceInput, id = 1): PriceDoc => ({ id, ...input })

const fxRateDoc = (input: FxRateInput, id = 1): FxRateDoc => ({ id, ...input })

const snapshotDoc = (input: SnapshotInput, id = 1): SnapshotDoc => ({
  id,
  date: input.date,
  baseCurrency: input.baseCurrency,
  totalValue: input.totalValue,
  valuedCount: input.valuedCount,
  unvaluedCount: input.unvaluedCount,
})

const storedSnapshot = (over: Partial<SnapshotDoc> = {}): SnapshotDoc => ({
  id: 5,
  date: SNAPSHOT_DATE,
  baseCurrency: 'EUR',
  totalValue: 1200,
  valuedCount: 3,
  unvaluedCount: 0,
  ...over,
})

const notUsed = (what: string) => () => Promise.reject(new Error(`${what} is not used here`))

const fakeCms = (options: FakeOptions = {}): FakeCms => {
  const prices: PriceInput[] = []
  const fxRates: FxRateInput[] = []
  const confirmed: Confirmation[] = []
  const created: SnapshotInput[] = []
  const patched: { readonly id: number; readonly input: SnapshotInput }[] = []
  const logs: FetchLogInput[] = []
  const events: AlertEventInput[] = [...(options.storedEvents ?? [])]
  const fired: { readonly id: number; readonly firedAt: string }[] = []
  const forgotten: number[] = []
  const pruned: { readonly owner: number; readonly firedBefore: string }[] = []
  let stored = options.snapshot ?? null
  let createFailures = options.failCreateSnapshot ?? 0
  let confirmCalls = 0

  const client: CmsClient = {
    listUserSettings: notUsed('listUserSettings'),
    readOwned: notUsed('readOwned'),
    listOpenHoldings: notUsed('listOpenHoldings'),
    listWatchedResearch: notUsed('listWatchedResearch'),
    listHeldSymbols: notUsed('listHeldSymbols'),
    listPriceHistories: notUsed('listPriceHistories'),
    writePriceHistory: notUsed('writePriceHistory'),
    listActiveAlerts: notUsed('listActiveAlerts'),
    listPreviousCloses: () => Promise.resolve(options.closes ?? new Map<string, PriceDoc>()),
    alertEventExists: (alert, firedAt) =>
      Promise.resolve(events.some((event) => event.alert === alert && event.firedAt === firedAt)),
    createAlertEvent: (input) => {
      if (options.failCreateAlertEvent === true) {
        return Promise.reject(new Error('the CMS answered 500'))
      }

      if (options.refuseCreateAlertEvent === true) {
        return Promise.reject(
          new CmsError('POST', '/api/alert-events', 400, 'The following field is invalid: alert'),
        )
      }

      if ('alert' in input) {
        events.push(input)
      }

      return Promise.resolve()
    },
    listUnlinkedMessages: notUsed('listUnlinkedMessages'),
    markAlertFired: (id, firedAt) => {
      if (options.failMarkAlertFired === true) {
        return Promise.reject(new Error('the CMS answered 500'))
      }

      fired.push({ id, firedAt })

      return Promise.resolve()
    },
    deleteAcknowledgedEvents: (owner, firedBefore) => {
      if (options.failPruneAlertEvents === true) {
        return Promise.reject(new Error('the CMS answered 500'))
      }

      pruned.push({ owner, firedBefore })

      return Promise.resolve(pruned.length)
    },
    listPushDevices: () => Promise.resolve(options.devices ?? []),
    deletePushDevice: (id) => {
      forgotten.push(id)

      return Promise.resolve()
    },
    latestMarket: () =>
      Promise.resolve({
        prices: new Map<string, PriceDoc>(),
        fxRates: [],
        malformedSymbols: new Set<string>(),
        malformedFxCount: 0,
      }),
    createPrice: (input) => {
      if (options.failCreatePrice === true) {
        return Promise.reject(new Error('the CMS answered 500'))
      }

      prices.push(input)

      return Promise.resolve(priceDoc(input, prices.length))
    },
    createFxRate: (input) => {
      fxRates.push(input)

      return Promise.resolve(fxRateDoc(input, fxRates.length))
    },
    confirmRows: (collection, ids, checkedAt) => {
      confirmCalls += 1

      if (options.failConfirm === true || options.failConfirmCall === confirmCalls) {
        return Promise.reject(new Error('the CMS answered 500'))
      }

      confirmed.push({ collection, ids, checkedAt })

      return Promise.resolve(
        options.confirmResult === undefined
          ? { confirmedIds: [...ids], failed: new Map<number, string>() }
          : options.confirmResult(ids),
      )
    },
    getSnapshotForDate: () => Promise.resolve(stored),
    createSnapshot: (input) => {
      if (createFailures > 0) {
        createFailures -= 1
        stored = options.appearsAfterFailedCreate ?? stored

        return Promise.reject(new Error('the snapshots date index rejected the insert'))
      }

      created.push(input)
      stored = snapshotDoc(input, 1)

      return Promise.resolve(stored)
    },
    updateSnapshot: (id, input) => {
      patched.push({ id, input })

      return Promise.resolve(snapshotDoc(input, id))
    },
    logFetch: (entry) => {
      logs.push(entry)

      return Promise.resolve()
    },
    listHistoryIds: () => Promise.resolve(new Map()),
    writeHistory: () => Promise.resolve(),
    listFetchFailuresSince: () => Promise.resolve([]),
  }

  return {
    client,
    prices,
    fxRates,
    confirmed,
    created,
    patched,
    logs,
    events,
    fired,
    forgotten,
    pruned,
  }
}

export {
  alertDoc,
  fakeCms,
  holdingDoc,
  OWNER,
  researchDoc,
  SNAPSHOT_DATE,
  settingsDoc,
  storedSnapshot,
}
