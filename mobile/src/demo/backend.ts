import { effectiveValuation, isPriceAlertRule, roundTo } from '@portfolio/shared'
import { File } from 'expo-file-system'
import type { FetchLike } from '@/lib/api'
import type { AccountItem, AuthSession, HistoryRange, RawHoldingDoc } from '@/lib/types'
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
  calendarOf,
  dashboardOf,
  eventOf,
  holdingAlertsOf,
  holdingsOf,
  researchDetailOf,
  researchListOf,
  valued,
} from './shape'
import { zipOf } from './zip'

/** The reserved `.invalid` domain never resolves, so a demo request cannot reach a server. */
const DEMO_ORIGIN = 'https://demo.invalid'

export const isDemo = (url: string): boolean => url.startsWith(DEMO_ORIGIN)

/** An `exp` of zero marks a session that is never renewed. */
export const DEMO_SESSION: AuthSession = {
  origin: DEMO_ORIGIN,
  token: 'demo',
  exp: 0,
  user: DEMO_USER,
}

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

class Refusal extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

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

const found = <T>(row: T | undefined): T => {
  if (row === undefined) {
    throw new Refusal('That record is no longer here.', 404)
  }
  return row
}

const rowOf = <T extends Row>(rows: readonly T[], id: number): T =>
  found(rows.find((row) => row.id === id))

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
  holding: null,
  research: null,
}

const BLANK_ALERT: Omit<StoredAlert, 'id'> = {
  rule: 'crosses-below',
  threshold: null,
  currency: '',
  cooldownHours: 168,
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
  const next: StoredNote = { ...note, ...known(BLANK_NOTE, body) }
  return body['buyZone'] === undefined
    ? next
    : {
        ...next,
        buyZone: { ...note.buyZone, ...next.buyZone },
        zoneStamp: effectiveValuation({ ...next }),
      }
}

type Collection = 'holdings' | 'accounts' | 'research' | 'events' | 'alerts'

const isCollection = (name: string): name is Collection =>
  ['holdings', 'accounts', 'research', 'events', 'alerts'].includes(name)

/** Answers the app's requests from a sample ledger held in memory. */
export function createDemo(clock: () => Date = () => new Date()): FetchLike {
  const store: DemoStore = sampleLedger(clock())
  const opening = valued(store, clock()).netWorth
  const openingCurrency = store.settings.baseCurrency
  const past = store.past.map(({ date, share }) => ({ date, value: roundTo(opening * share, 2) }))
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
        store.holdings.push({ ...BLANK_HOLDING, ...holdingFields(body), id, updatedAt })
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
      default: {
        const alert = { ...BLANK_ALERT, ...known(BLANK_ALERT, body), id }
        store.alerts.push({
          ...alert,
          currency: isPriceAlertRule(alert.rule) ? alert.currency : '',
        })
        break
      }
    }
    return { id }
  }

  function change(collection: Collection, id: number, body: Body): void {
    const updatedAt = clock().toISOString()
    switch (collection) {
      case 'holdings': {
        const holding = rowOf(store.holdings, id)
        store.holdings = replaced(store.holdings, { ...holding, ...holdingFields(body), updatedAt })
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
        const note = rowOf(store.notes, id)
        store.notes = replaced(store.notes, { ...noteWith(note, body), updatedAt })
        break
      }
      case 'events': {
        const event = rowOf(store.events, id)
        store.events = replaced(store.events, { ...event, ...eventFields(body), updatedAt })
        break
      }
      default: {
        const alert = rowOf(store.alerts, id)
        store.alerts = replaced(store.alerts, { ...alert, ...known(BLANK_ALERT, body) })
        break
      }
    }
  }

  function remove(collection: Collection, id: number): void {
    switch (collection) {
      case 'holdings':
        store.holdings = without(store.holdings, id)
        store.alerts = store.alerts.filter((alert) => alert.holding !== id)
        store.events = store.events.map((event) =>
          event.holding === id ? { ...event, holding: null } : event,
        )
        break
      case 'accounts':
        store.accounts = without(store.accounts, id)
        store.holdings = store.holdings.map((holding) =>
          holding.accountId === id ? { ...holding, accountId: null } : holding,
        )
        break
      case 'research':
        store.notes = without(store.notes, id)
        store.alerts = store.alerts.filter((alert) => alert.research !== id)
        store.artifacts = store.artifacts.filter((artifact) => artifact.research !== id)
        store.events = store.events.map((event) =>
          event.research === id ? { ...event, research: null } : event,
        )
        break
      case 'events':
        store.events = without(store.events, id)
        break
      default:
        store.alerts = without(store.alerts, id)
        break
    }
  }

  async function attach(research: number, form: FormData): Promise<void> {
    rowOf(store.notes, research)
    const parts = (form as unknown as { getParts: () => readonly FilePart[] }).getParts()
    const file = parts.find((part) => part.fieldName === 'file')
    if (file?.uri === undefined) {
      throw new Refusal('Choose a file to attach.', 400)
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
    const { accounts, holdings, notes, events, alerts, settings } = store
    const text = (value: unknown) => JSON.stringify(value, null, 2)
    return fileResponse(
      zipOf({
        'accounts.json': text(accounts),
        'holdings.json': text(holdings),
        'research.json': text(notes),
        'events.json': text(events),
        'alerts.json': text(alerts),
        'settings.json': text(settings),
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
      return json(
        third === 'alerts'
          ? holdingAlertsOf(store, rowOf(store.holdings, id))
          : holdingsOf(store, params.get('group') === 'category' ? 'category' : 'account', clock()),
      )
    }
    if (head === 'accounts') {
      return json({ accounts: store.accounts })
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
        tags: [],
        apiKeys: { keys: [], connected: false, operationsToday: 0, plan: DEMO_USER.plan },
        mcpUrl: '',
      })
    }
    throw new Refusal('Not found.', 404)
  }

  function act(path: readonly string[], body: Body): Response {
    const [head = '', second, third] = path
    const id = Number(second)
    if (head === 'refresh-prices') {
      return json({ state: 'ok', message: 'Sample prices do not change.' })
    }
    if (head === 'export') {
      return exported()
    }
    if (head === 'alerts' && second === 'acknowledge') {
      store.inbox = without(store.inbox, Number(body['id']))
      return json({ ok: true })
    }
    if (head === 'research' && third === 'confirm-zone') {
      const note = rowOf(store.notes, id)
      change('research', id, { buyZone: note.buyZone })
      return json({ ok: true })
    }
    if (head === 'research' && third === 'updates') {
      const { updates } = rowOf(store.notes, id)
      const { note, date, priceAtUpdate = null } = body
      change('research', id, {
        updates: [...updates, { id: String(newId()), note, date, priceAtUpdate }],
      })
      return json({ ok: true })
    }
    if (head === 'delete-membership') {
      if (String(body['confirmEmail']).toLowerCase() !== DEMO_USER.email) {
        throw new Refusal('Type the email address you sign in with to confirm.', 400)
      }
      return json({ ok: true })
    }
    if (isCollection(head) && second === undefined) {
      return json(create(head, body), 201)
    }
    return json({ ok: true })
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
    const fields = typeof body === 'string' ? (JSON.parse(body) as Body) : {}
    if (method === 'POST') {
      return act(path, fields)
    }
    if (method === 'PATCH' && head === 'settings') {
      store.settings = { ...store.settings, ...settingsFields(fields) }
    } else if (method === 'PATCH' && isCollection(head)) {
      change(head, Number(second), fields)
    } else if (method === 'DELETE' && head === 'artifacts') {
      store.artifacts = without(store.artifacts, Number(second))
    } else if (method === 'DELETE' && isCollection(head)) {
      remove(head, Number(second))
    }
    return json({ ok: true })
  }

  return async (input, init = {}) => {
    try {
      return await answer(new URL(input), init)
    } catch (error) {
      if (error instanceof Refusal) {
        return json({ error: error.message }, error.status)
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
