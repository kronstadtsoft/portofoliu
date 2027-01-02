import {
  type AccountScope,
  calendarDay,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  effectiveValuation,
  factorsTo,
  holdingAlertsPath,
  isIncome,
  isPriceAlertRule,
  isTrade,
  type LabelLocale,
  type LedgerTransaction,
  lexicalFromText,
  MS_PER_DAY,
  nextRepeat,
  POLICY_TITLE,
  policySkeletonDoc,
  positionAfter,
  researchAlertsPath,
  shownOverTime,
  summaryPeriodOf,
} from '@portfolio/shared'
import { File } from 'expo-file-system'
import { ApiError, type FetchLike } from '@/lib/api'
import type { AccountItem, AuthSession, HistoryRange, RawHoldingDoc } from '@/lib/types'
import { demoListings } from './listings'
import {
  BLANK_HOLDING,
  BLANK_NOTE,
  DEMO_USER,
  type DemoStore,
  type Settings,
  type StoredAlert,
  type StoredEvent,
  type StoredNote,
  sampleLedger,
} from './sample'
import {
  accountOf,
  activityOf,
  alertsOf,
  calendarOf,
  dashboardOf,
  eventOf,
  exposureOf,
  holdingAlertsOf,
  holdingExposureOf,
  holdingsOf,
  methodologyHistoryOf,
  methodologyOf,
  pastDays,
  researchDetailOf,
  researchListOf,
  revisionOf,
  storeIn,
  summaryOf,
  transactionsOf,
  wholeReturnOf,
} from './shape'
import { zipOf } from './zip'

/** The reserved `.invalid` domain never resolves, so a demo request cannot reach a server. */
const DEMO_ORIGIN = 'https://demo.invalid'

export const isDemo = (url: string): boolean =>
  url === DEMO_ORIGIN || url.startsWith(`${DEMO_ORIGIN}/`)

/** An `exp` of zero marks a session that is never renewed. */
export const DEMO_SESSION: AuthSession = {
  origin: DEMO_ORIGIN,
  token: 'demo',
  exp: 0,
  user: DEMO_USER,
}

const langOf = (params: URLSearchParams): LabelLocale => (params.get('lang') === 'ro' ? 'ro' : 'en')

type Body = Readonly<Record<string, unknown>>

interface Row {
  readonly id: number
}

/** What React Native's `FormData` holds for a picked file. */
interface FilePart {
  readonly fieldName: string
  readonly string?: string
  readonly uri?: string
  readonly name?: string
  readonly type?: string
}

const scopeOf = (raw: string | null | undefined): AccountScope | null =>
  raw === 'direct' ? raw : raw ? Number(raw) : null

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

/** React Native cannot build a `Response` from bytes, so the one reader the app calls is set. */
function fileResponse(bytes: Uint8Array<ArrayBuffer>, filename: string, type: string): Response {
  const response = new Response(null, {
    headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${filename}"` },
  })
  return Object.assign(response, { arrayBuffer: async () => bytes.slice().buffer })
}

function rowOf<T extends Row>(rows: readonly T[], id: number): T {
  const row = rows.find((candidate) => candidate.id === id)
  if (row === undefined) {
    throw new ApiError('That record is no longer here.', 404, 'not-found')
  }
  return row
}

const without = <T extends Row>(rows: readonly T[], id: number): T[] =>
  rows.filter((row) => row.id !== id)

const replaced = <T extends Row>(rows: readonly T[], next: T): T[] =>
  rows.map((row) => (row.id === next.id ? next : row))

/** The fields of `body` that the stored record has, so a request id or a typo is not kept. */
const known = <T extends object>(blank: T, body: Body): Partial<T> =>
  Object.fromEntries(Object.entries(body).filter(([key]) => key in blank)) as Partial<T>

const moneyOf = (value: unknown): RawHoldingDoc['costBasis'] => {
  const money = value as RawHoldingDoc['costBasis'] | { readonly amount: null } | null
  return money === null || money.amount === null
    ? null
    : { amount: money.amount, currency: money.currency }
}

function holdingFields(body: Body): Partial<RawHoldingDoc> {
  const { account, costBasis, manualValue } = body
  return {
    ...known(BLANK_HOLDING, body),
    ...(account === undefined ? {} : { accountId: account as number | null }),
    ...(costBasis === undefined ? {} : { costBasis: moneyOf(costBasis) }),
    ...(manualValue === undefined
      ? {}
      : {
          manualValue: moneyOf(manualValue),
          manualValueAsOf: (manualValue as { readonly asOf: string | null }).asOf,
        }),
  }
}

const BLANK_ACCOUNT: Omit<AccountItem, 'id' | 'updatedAt'> = {
  name: '',
  institution: null,
  type: null,
  currency: null,
  archived: false,
}

const BLANK_EVENT: Omit<StoredEvent, 'id' | 'updatedAt'> = {
  title: '',
  date: '',
  type: 'custom',
  done: false,
  notes: null,
  repeats: null,
  holding: null,
  research: null,
}

const BLANK_TRANSACTION: Omit<LedgerTransaction, 'id' | 'holdingId'> = {
  type: 'buy',
  day: '',
  quantity: null,
  amount: 0,
  currency: 'EUR',
  taxWithheld: null,
  changesHolding: false,
  notes: null,
  recordedAt: null,
  updatedAt: null,
}

const BLANK_ALERT: Omit<StoredAlert, 'id'> = {
  rule: 'crosses-below',
  threshold: null,
  currency: '',
  cooldownHours: DEFAULT_ALERT_COOLDOWN_HOURS,
  lastFiredAt: null,
  active: true,
  holding: null,
  research: null,
}

function eventFields(body: Body): Partial<StoredEvent> {
  const { date } = body
  return {
    ...known(BLANK_EVENT, body),
    ...(typeof date === 'string' ? { date: date.slice(0, 10) } : {}),
  }
}

/** Setting a zone ties it to the valuation of that moment; a later valuation makes it stale. */
function noteWith(note: StoredNote, body: Body): StoredNote {
  const written: StoredNote = { ...note, ...known(BLANK_NOTE, body) }
  const before = revisionOf(note)
  const after = revisionOf(written)
  const revalued = before?.value !== after?.value
  // Values in two currencies are not on one scale.
  const from = note.intrinsicValue.currency ?? note.valuedIn
  const to = written.intrinsicValue.currency
  const sameCurrency = from === null || to === null || from === to
  const next: StoredNote = {
    ...written,
    earlierValues: sameCurrency
      ? [...note.earlierValues, ...(revalued && before !== null ? [before] : [])]
      : [],
    valuedIn: to ?? from,
    otherCurrency:
      note.otherCurrency || (!sameCurrency && (before !== null || note.earlierValues.length > 0)),
    revisionReason:
      (revalued || !sameCurrency) && body['revisionReason'] === undefined
        ? null
        : written.revisionReason,
  }
  return body['buyZone'] === undefined
    ? next
    : {
        ...next,
        buyZone: { ...note.buyZone, ...next.buyZone },
        zoneStamp: effectiveValuation({ ...next }),
      }
}

const alertWith = (alert: StoredAlert, body: Body): StoredAlert => {
  const next = { ...alert, ...known(BLANK_ALERT, body) }
  return isPriceAlertRule(next.rule) ? next : { ...next, currency: '' }
}

const COLLECTIONS = [
  'holdings',
  'accounts',
  'research',
  'events',
  'alerts',
  'transactions',
] as const

type Collection = (typeof COLLECTIONS)[number]

const isCollection = (name: string): name is Collection =>
  (COLLECTIONS as readonly string[]).includes(name)

function transactionWith(entry: LedgerTransaction, body: Body, now: Date): LedgerTransaction {
  const { date } = body
  const next: LedgerTransaction = {
    ...entry,
    ...known(entry, body),
    ...(typeof date === 'string' ? { day: date.slice(0, 10) } : {}),
  }
  if ((calendarDay(next.day) ?? 0) > now.getTime() + MS_PER_DAY) {
    throw new ApiError('That day has not come yet.', 400, 'day-ahead')
  }
  const taxed = isIncome(next.type) ? next : { ...next, taxWithheld: null }
  return isTrade(next.type) ? taxed : { ...taxed, quantity: null, changesHolding: false }
}

/** The holding after a trade it did not include yet. Selling the last unit closes it. */
function holdingAfter(
  holding: RawHoldingDoc,
  entry: LedgerTransaction,
  fxRates: DemoStore['fxRates'],
): RawHoldingDoc {
  const { type, day, quantity, amount, currency } = entry
  if (!(entry.changesHolding && isTrade(type))) {
    return holding
  }
  if (holding.closedAt !== null) {
    throw new ApiError('This holding is closed.', 400, 'trade-closed')
  }
  const { costBasis } = holding
  const cost =
    costBasis === null || costBasis.currency === null
      ? null
      : { amount: costBasis.amount, currency: costBasis.currency }
  const factor = cost === null ? null : factorsTo(fxRates, cost.currency)(currency)
  const after = positionAfter(
    { quantity: holding.quantity, cost },
    {
      type,
      quantity: quantity ?? 0,
      ...(cost === null || factor === null
        ? { amount, currency }
        : { amount: amount * factor, currency: cost.currency }),
    },
  )
  if (after === 'too-many') {
    throw new ApiError('That is more units than the holding has.', 400, 'trade-too-many')
  }
  if (after === 'currency') {
    throw new ApiError(
      `The cost of this holding is in ${cost?.currency}.`,
      400,
      'trade-currency',
      {},
      cost?.currency ?? null,
    )
  }
  return {
    ...holding,
    quantity: after.quantity,
    costBasis: after.cost,
    closedAt: after.quantity === 0 ? `${day}T00:00:00.000Z` : null,
  }
}

/** Answers the app's requests from a sample ledger held in memory. */
export function createDemo(clock: () => Date = () => new Date()): FetchLike {
  const store: DemoStore = sampleLedger(clock())
  const openingCurrency = store.settings.baseCurrency
  const sample = {
    ...store,
    holdings: [...store.holdings],
    transactions: [...store.transactions],
  }
  const past = pastDays(sample, clock())
  let lastId = 100

  const newId = (): number => {
    lastId += 1
    return lastId
  }

  function create(collection: Collection, body: Body): Row {
    const id = newId()
    const updatedAt = clock().toISOString()
    switch (collection) {
      case 'holdings':
        store.holdings.push(placed({ ...BLANK_HOLDING, ...holdingFields(body), id, updatedAt }))
        break
      case 'accounts':
        store.accounts.push({ ...BLANK_ACCOUNT, ...known(BLANK_ACCOUNT, body), id, updatedAt })
        break
      case 'research':
        store.notes.push(noteWith({ ...BLANK_NOTE, id, updatedAt }, body))
        break
      case 'events':
        store.events.push({ ...BLANK_EVENT, ...eventFields(body), id, updatedAt })
        break
      case 'transactions': {
        const holding = rowOf(store.holdings, Number(body['holding']))
        const blank = { ...BLANK_TRANSACTION, id, holdingId: holding.id }
        const written = transactionWith(blank, body, clock())
        const changed = holdingAfter(holding, written, store.fxRates)
        store.transactions.push({ ...written, recordedAt: updatedAt, updatedAt })
        store.holdings = replaced(store.holdings, { ...changed, updatedAt })
        break
      }
      default:
        store.alerts.push(alertWith({ ...BLANK_ALERT, id }, body))
    }
    return { id }
  }

  function change(collection: Collection, id: number, body: Body): void {
    const updatedAt = clock().toISOString()
    switch (collection) {
      case 'holdings': {
        const next = { ...rowOf(store.holdings, id), ...holdingFields(body), updatedAt }
        store.holdings = replaced(store.holdings, placed(next))
        break
      }
      case 'accounts': {
        const account = rowOf(store.accounts, id)
        const next = { ...account, ...known(BLANK_ACCOUNT, body), updatedAt }
        store.accounts = replaced(store.accounts, next)
        if (next.archived && !account.archived) {
          store.holdings = store.holdings.map((holding) =>
            holding.accountId === id && holding.closedAt === null
              ? { ...holding, closedAt: updatedAt, updatedAt }
              : holding,
          )
        }
        break
      }
      case 'research': {
        const next = { ...noteWith(rowOf(store.notes, id), body), updatedAt }
        store.notes = replaced(store.notes, next)
        break
      }
      case 'events': {
        const event = rowOf(store.events, id)
        const next = { ...event, ...eventFields(body), updatedAt }
        store.events = replaced(store.events, next)
        if (next.done && !event.done && next.repeats) {
          const date = nextRepeat(next.date, next.repeats, updatedAt.slice(0, 10))
          const follows = `${id} ${next.date}`
          if (!store.events.some((other) => other.follows === follows)) {
            store.events.push({ ...next, id: newId(), date, done: false, follows })
          }
        }
        break
      }
      case 'transactions': {
        const next = transactionWith(rowOf(store.transactions, id), body, clock())
        store.transactions = replaced(store.transactions, { ...next, updatedAt })
        break
      }
      default:
        store.alerts = replaced(store.alerts, alertWith(rowOf(store.alerts, id), body))
    }
  }

  /** Keeps a document as it is saved now, behind the versions it had. */
  function keepMethodology(parent: number, body: Body): void {
    const last = methodologyOf(store).find(({ id }) => id === parent)
    const blank = { title: POLICY_TITLE, status: 'draft' as const, body: null }
    const { title, status, body: text } = { ...blank, ...last, ...known(blank, body) }
    if (status === 'current') {
      for (const other of methodologyOf(store)) {
        if (other.id !== parent && other.status === 'current') {
          keepMethodology(other.id, { status: 'archived' })
        }
      }
    }
    const savedAt = clock().toISOString()
    store.methodology = [
      ...store.methodology,
      { id: newId(), parent, title, status, body: text, savedAt },
    ]
  }

  function writeMethodology(method: string, id: number | null, body: Body): Response {
    const document = id === null ? newId() : rowOf(methodologyOf(store), id).id
    if (method === 'DELETE') {
      store.methodology = store.methodology.filter(({ parent }) => parent !== document)
    } else if (id === null) {
      const text = body['start'] === 'blank' ? lexicalFromText('') : policySkeletonDoc()
      keepMethodology(document, { status: 'current', body: text })
    } else {
      keepMethodology(document, body)
    }
    return json({ id: document })
  }

  /** Removes what belongs to a record that is going. An event on two records keeps the other. */
  function unlink(subject: 'holding' | 'research', id: number): void {
    const other = subject === 'holding' ? 'research' : 'holding'
    const page = subject === 'holding' ? holdingAlertsPath(id) : researchAlertsPath(id)
    store.alerts = store.alerts.filter((alert) => alert[subject] !== id)
    store.inbox = store.inbox.filter((fired) => fired.manageAt !== page)
    store.cleared = store.cleared.filter((fired) => fired.manageAt !== page)
    store.events = store.events
      .filter((event) => event[subject] !== id || event[other] !== null)
      .map((event) => (event[subject] === id ? { ...event, [subject]: null } : event))
  }

  /** An archived account holds nothing open, so its total cannot count without it. */
  function placed(holding: RawHoldingDoc): RawHoldingDoc {
    const account = store.accounts.find(({ id }) => id === holding.accountId)
    if (holding.closedAt === null && account?.archived === true) {
      throw new ApiError('This holding is in an archived account. Unarchive it first.', 400)
    }
    return holding
  }

  function remove(collection: Collection, id: number): void {
    switch (collection) {
      case 'holdings':
        store.holdings = without(store.holdings, id)
        store.transactions = store.transactions.filter((entry) => entry.holdingId !== id)
        unlink('holding', id)
        break
      case 'accounts':
        store.accounts = without(store.accounts, id)
        store.holdings = store.holdings.map((holding) =>
          holding.accountId === id ? { ...holding, accountId: null } : holding,
        )
        break
      case 'research':
        store.notes = without(store.notes, id)
        store.artifacts = store.artifacts.filter((artifact) => artifact.research !== id)
        unlink('research', id)
        break
      case 'events':
        store.events = without(store.events, id)
        break
      case 'transactions':
        store.transactions = without(store.transactions, id)
        break
      default:
        store.alerts = without(store.alerts, id)
    }
  }

  async function attach(research: number, form: FormData): Promise<void> {
    rowOf(store.notes, research)
    const parts = (form as unknown as { getParts: () => readonly FilePart[] }).getParts()
    const file = parts.find((part) => part.fieldName === 'file')
    if (file?.uri === undefined) {
      throw new ApiError('Choose a file to attach.', 400)
    }
    const textOf = (name: string) => parts.find((part) => part.fieldName === name)?.string ?? null
    store.artifacts.push({
      id: newId(),
      research,
      type: textOf('type') ?? 'other',
      year: null,
      filename: file.name ?? 'document',
      notes: textOf('notes'),
      mimeType: file.type ?? 'application/octet-stream',
      bytes: new Uint8Array(await new File(file.uri).arrayBuffer()),
    })
  }

  function exported(): Response {
    const { accounts, holdings, notes, events, alerts, transactions, settings } = store
    const text = (value: unknown) => JSON.stringify(value, null, 2)
    return fileResponse(
      zipOf({
        'accounts.json': text(accounts),
        'holdings.json': text(holdings),
        'research.json': text(notes),
        'events.json': text(events),
        'methodology.json': text(store.methodology),
        'alerts.json': text(alerts),
        'transactions.json': text(transactions),
        'settings.json': text(settings),
        'history.json': text(past),
        ...Object.fromEntries(
          store.artifacts.map(({ id, filename, bytes }) => [`files/${id}-${filename}`, bytes]),
        ),
      }),
      'portofoliu-demo.zip',
      'application/zip',
    )
  }

  function read(path: readonly string[], params: URLSearchParams): Response {
    const [head = '', second, third] = path
    const id = Number(second)
    if (head === 'auth' && second === 'me') {
      return json({ user: DEMO_USER })
    }
    if (head === 'dashboard') {
      const range = (params.get('range') ?? '30d') as HistoryRange
      // Earlier totals are kept in the currency they were recorded in, as the server does.
      const comparable = store.settings.baseCurrency === openingCurrency ? past : []
      return json(dashboardOf(store, comparable, range, clock()))
    }
    if (head === 'holdings') {
      if (third === undefined) {
        const mode = params.get('group') === 'category' ? 'category' : 'account'
        return json(holdingsOf(store, mode, clock()))
      }
      const holding = rowOf(store.holdings, id)
      if (third === 'exposure') {
        return json(holdingExposureOf(store, holding, langOf(params)))
      }
      return json(
        third === 'transactions'
          ? transactionsOf(store, holding, clock(), params.get('entry'))
          : holdingAlertsOf(store, holding),
      )
    }
    if (head === 'return') {
      const part = storeIn(store, scopeOf(params.get('account')))
      return json(
        second === 'over-time'
          ? { overTime: shownOverTime(wholeReturnOf(part, clock(), true).overTime, params) }
          : wholeReturnOf(part, clock()),
      )
    }
    if (head === 'alerts') {
      return json(alertsOf(store))
    }
    if (head === 'summary') {
      return json(summaryOf(store, sample, summaryPeriodOf(params.get('period')), clock()))
    }
    if (head === 'activity') {
      return json(activityOf(store, params.has('all'), clock()))
    }
    if (head === 'instruments') {
      return json({ matches: demoListings(params.get('q') ?? '') })
    }
    if (head === 'exposure') {
      return json(exposureOf(store, langOf(params), clock()))
    }
    if (head === 'accounts') {
      const scope = scopeOf(second)
      if (scope === null) {
        return json({ accounts: store.accounts })
      }
      if (scope !== 'direct') {
        rowOf(store.accounts, scope)
      }
      return json(accountOf(store, scope, clock()))
    }
    if (head === 'methodology') {
      return json(
        second === undefined
          ? { documents: methodologyOf(store), timeZone: store.settings.timeZone }
          : methodologyHistoryOf(store, rowOf(methodologyOf(store), id)),
      )
    }
    if (head === 'research') {
      return json(
        second === undefined
          ? researchListOf(store, params)
          : researchDetailOf(store, rowOf(store.notes, id), clock()),
      )
    }
    if (head === 'artifacts' && third === 'file') {
      const { bytes, filename, mimeType } = rowOf(store.artifacts, id)
      return fileResponse(bytes, filename, mimeType)
    }
    if (head === 'calendar') {
      return json(calendarOf(store, params, clock()))
    }
    if (head === 'events') {
      return json(eventOf(rowOf(store.events, id)))
    }
    if (head === 'settings') {
      return json({
        user: DEMO_USER,
        settings: store.settings,
        // Nothing leaves the phone in the demo, so nothing could send it an alert.
        pushPlatforms: [],
        tags: [],
        apiKeys: { keys: [], connected: false, operationsToday: 0, plan: DEMO_USER.plan },
        mcpUrl: '',
      })
    }
    throw new ApiError('Not found.', 404, 'not-found')
  }

  function act(path: readonly string[], body: Body): Response {
    const [head = '', second, third] = path
    const id = Number(second)
    if (head === 'refresh-prices') {
      const checkedAt = clock().toISOString()
      store.prices = new Map(
        [...store.prices].map(([key, price]) => [key, { ...price, checkedAt }]),
      )
      store.fxRates = store.fxRates.map((rate) => ({ ...rate, checkedAt }))
      return json({ state: 'sample', message: 'Sample prices do not change.' })
    }
    if (head === 'export') {
      return exported()
    }
    if (head === 'alerts' && second === 'acknowledge') {
      const ids = new Set(Array.isArray(body['ids']) ? body['ids'] : [body['id']])
      const fired = store.inbox.filter((alert) => ids.has(alert.id))
      store.cleared = [...fired, ...store.cleared]
      store.inbox = store.inbox.filter((alert) => !ids.has(alert.id))
      return json({ ok: true })
    }
    if (head === 'research' && third === 'confirm-zone') {
      const note = rowOf(store.notes, id)
      change('research', id, { buyZone: note.buyZone })
      return json({ ok: true })
    }
    if (head === 'research' && third === 'updates') {
      const { updates } = rowOf(store.notes, id)
      const { note, priceAtUpdate = null } = body
      const date = body['date'] || clock().toISOString()
      change('research', id, {
        updates: [...updates, { id: String(newId()), note, date, priceAtUpdate }],
      })
      return json({ ok: true })
    }
    if (head === 'delete-membership') {
      if (String(body['confirmEmail']).toLowerCase() !== DEMO_USER.email) {
        throw new ApiError(
          'Type the email address you sign in with to confirm.',
          400,
          'confirm-email',
        )
      }
      return json({ ok: true })
    }
    if (head === 'holdings' && third === 'confirm-value') {
      const updatedAt = clock().toISOString()
      const holding = { ...rowOf(store.holdings, id), manualValueAsOf: updatedAt, updatedAt }
      store.holdings = replaced(store.holdings, holding)
      return json({ ok: true })
    }
    if (head === 'holdings' && third === 'skip-dividend') {
      store.skipped = new Map([...store.skipped, [id, String(body['day'])]])
      return json({ ok: true })
    }
    if (head === 'holdings' && third === 'exposure') {
      const holding = rowOf(store.holdings, id)
      if (holding.kind !== 'stock') {
        throw new ApiError('The sample cannot read lists.', 400, 'exposure-sample')
      }
      const whole = (key: unknown) => (key === '' ? null : { [String(key)]: 100 })
      const written = { sectors: whole(body['sectors']), countries: whole(body['countries']) }
      store.exposure = new Map([...store.exposure, [id, written]])
      return json({ ok: true })
    }
    if (head === 'holdings' && third === 'split') {
      throw new ApiError('That split was already answered.', 400, 'split-stale')
    }
    if (isCollection(head) && second === undefined) {
      return json(create(head, body), 201)
    }
    if (head === 'auth' && second === 'logout') {
      return json({ ok: true })
    }
    throw new ApiError('Not found.', 404, 'not-found')
  }

  async function answer(url: URL, { method = 'GET', body }: RequestInit): Promise<Response> {
    const path = url.pathname.split('/').filter(Boolean).slice(2)
    const [head = '', second, third] = path
    if (method === 'GET') {
      return read(path, url.searchParams)
    }
    if (third === 'artifacts') {
      await attach(Number(second), body as FormData)
      return json({ ok: true }, 201)
    }
    if (third === 'fund-file') {
      throw new ApiError('The sample cannot read files.', 400, 'import-sample')
    }
    if ((head === 'transactions' || head === 'holdings') && second === 'import') {
      throw new ApiError('The sample cannot read files.', 400, 'import-sample')
    }
    const fields = typeof body === 'string' ? (JSON.parse(body) as Body) : {}
    if (head === 'methodology') {
      return writeMethodology(method, second === undefined ? null : Number(second), fields)
    }
    if (method === 'POST') {
      return act(path, fields)
    }
    if (method === 'PATCH' && head === 'settings') {
      store.settings = {
        ...store.settings,
        ...settingsFields(fields),
        updatedAt: clock().toISOString(),
      }
    } else if (method === 'PATCH' && isCollection(head)) {
      change(head, Number(second), fields)
    } else if (method === 'DELETE' && head === 'artifacts') {
      store.artifacts = without(store.artifacts, Number(second))
    } else if (method === 'DELETE' && isCollection(head)) {
      remove(head, Number(second))
    } else {
      throw new ApiError('Not found.', 404, 'not-found')
    }
    return json({ ok: true })
  }

  return async (input, init = {}) => {
    try {
      return await answer(new URL(input), init)
    } catch (error) {
      if (error instanceof ApiError) {
        const { message, status, code, about } = error
        return json({ error: message, code, about }, status)
      }
      throw error
    }
  }
}

function settingsFields({ allocationTargets, ...fields }: Body): Partial<Settings> {
  return {
    ...(fields as Partial<Settings>),
    ...(allocationTargets === undefined
      ? {}
      : { targets: allocationTargets as Settings['targets'] }),
  }
}
