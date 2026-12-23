import { MARKET_LATEST_PATH } from '@portfolio/shared'
import { createFakeBucket, createFakeMailer } from './bindings'

type Row = Readonly<Record<string, unknown>>

interface CmsRequest {
  readonly method: string
  readonly url: URL
  readonly body: Row
}

type Answer = Response | readonly Row[] | undefined

/**
 * Rows, or a function asked on each request. One that returns nothing only watches, and the
 * default answer follows. `GET` market rows are the stored prices.
 */
type Route = readonly Row[] | ((request: CmsRequest) => Answer | Promise<Answer>)

/** Keyed by method and path, for example `POST /api/prices`. */
type Routes = Readonly<Record<string, Route>>

const LATEST_MARKET = `GET ${MARKET_LATEST_PATH}`

const FIRST_NEW_ID = 1000

/**
 * The CMS as the worker reaches it, through its service binding. A route that is not named
 * answers as an empty CMS does: no rows on a read or a delete, the stored document on a write.
 * Every request is added to `log`.
 */
const cmsBinding = (routes: Routes = {}, log: CmsRequest[] = []): Fetcher => {
  let nextId = FIRST_NEW_ID

  const stored = ({ url, body }: CmsRequest): Response => {
    const ids = url.searchParams.get('where[id][in]')

    if (ids === null) {
      nextId += 1

      return Response.json({ doc: { id: nextId, ...body } }, { status: 201 })
    }

    const docs = ids
      .split(',')
      .filter((id) => id !== '')
      .map((id) => ({ id: Number(id), ...body }))

    return Response.json({ docs, errors: [] })
  }

  const respond = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? 'GET'
    const request = { method, url, body: JSON.parse(String(init?.body ?? '{}')) as Row }
    const key = `${method} ${url.pathname}`
    const route = routes[key]

    log.push(request)

    const answer = typeof route === 'function' ? await route(request) : route

    if (answer instanceof Response) {
      return answer
    }

    if (answer === undefined && (method === 'POST' || method === 'PATCH')) {
      return stored(request)
    }

    const rows = answer ?? []

    return Response.json(key === LATEST_MARKET ? { prices: rows, fxRates: [] } : { docs: rows })
  }

  return { fetch: respond } as unknown as Fetcher
}

const refreshEnv = (routes: Routes, over: Partial<Record<keyof Env, unknown>> = {}): Env =>
  ({
    CMS: cmsBinding(routes),
    OPS: createFakeBucket().bucket,
    EMAIL: createFakeMailer().binding,
    MEMBER_MAIL_FROM: 'no-reply@portofoliu.app',
    AGENT_API_KEY: 'agent-key',
    REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
    ...over,
  }) as unknown as Env

const settingsRow = (owner: number, over: Row = {}): Row => ({
  id: owner,
  owner: { id: owner, email: `member${owner}@example.invalid`, status: 'active' },
  baseCurrency: 'USD',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
  ...over,
})

/** A stock on a price feed, as the CMS lists it. */
const feedRow = (id: number, owner: number, symbol: string, quantity = 1): Row => ({
  id,
  owner,
  kind: 'stock',
  valuation: 'price-feed',
  lifecycle: 'active',
  symbol,
  quantity,
  closedAt: null,
})

const askedOwners = ({ url }: CmsRequest): readonly number[] =>
  (url.searchParams.get('where[owner][in]') ?? '').split(',').map(Number)

export type { CmsRequest, Row }
export { askedOwners, cmsBinding, feedRow, LATEST_MARKET, refreshEnv, settingsRow }
