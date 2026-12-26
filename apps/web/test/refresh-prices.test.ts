import { RouterContextProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cloudflareContext } from '../app/lib/context'
import { shouldRefreshHoldingEdit, shouldRefreshHoldingReopen } from '../app/lib/ledger-fields'
import { refreshAfterSave, refreshPrices } from '../app/lib/portfolio.server'
import { action as holdingsAction } from '../app/routes/holdings'
import { action as editHoldingAction } from '../app/routes/holdings.$id.edit'
import { action as newHoldingAction } from '../app/routes/holdings.new'
import { action as editResearchAction } from '../app/routes/research.$id.edit'
import { action as newResearchAction } from '../app/routes/research.new'
import { action as settingsAction } from '../app/routes/settings'

const env = {
  PRICES_DEV_URL: 'http://prices.test',
  REFRESH_TOKEN: 'test-refresh-token-not-a-real-secret',
  REFRESH_LIMITER: { limit: () => Promise.resolve({ success: true }) },
} as unknown as Env

const answering = (status: number, body: unknown = {}) => {
  const sent: { request: Request; init: RequestInit }[] = []
  vi.stubGlobal('fetch', (input: string, init: RequestInit) => {
    sent.push({ request: new Request(input, init), init })
    const payload = typeof body === 'string' ? body : JSON.stringify(body)
    return Promise.resolve(new Response(payload, { status }))
  })
  return sent
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('refreshPrices', () => {
  it('asks the prices worker for one member’s refresh with a bounded timeout signal', async () => {
    const sent = answering(200)
    expect(await refreshPrices(env, 7)).toEqual({ state: 'ok', message: 'Prices refreshed.' })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.request.headers.get('content-type')).toBe('application/json')
    expect(await sent[0]?.request.json()).toEqual({ owner: 7 })
    expect(sent[0]?.init.signal).toBeInstanceOf(AbortSignal)
  })

  it('uses distinct keys for manual and automatic refreshes on REFRESH_LIMITER', async () => {
    const sent = answering(200)
    const keys: string[] = []
    const limited = {
      ...env,
      REFRESH_LIMITER: {
        limit: ({ key }: { key: string }) => {
          keys.push(key)
          return Promise.resolve({ success: key === 'refresh-auto:7' })
        },
      },
    } as unknown as Env

    expect(await refreshPrices(limited, 7, 'manual')).toMatchObject({
      state: 'failed',
      message: 'Please wait a minute before refreshing prices again.',
    })
    expect(await refreshPrices(limited, 7, 'auto')).toMatchObject({ state: 'ok' })
    expect(keys).toEqual(['refresh-manual:7', 'refresh-auto:7'])
    expect(sent).toHaveLength(1)
  })

  it('tells the member quietly that a run for every account is under way', async () => {
    answering(202)
    expect(await refreshPrices(env, 7)).toMatchObject({
      state: 'skipped',
      message: expect.stringContaining('Reload in a minute'),
    })
  })

  it('surfaces a clean timeout notice when the refresh signal aborts', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
    )
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'failed',
      code: 'refresh-timeout',
      message:
        'The price refresh timed out. Prices may still arrive — reload in a minute to check.',
    })
  })

  it('surfaces an unreachable notice on network failure', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network down')))
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'failed',
      code: 'refresh-failed',
      message: 'The price refresh could not be reached. Nothing was refreshed.',
    })
  })

  it('names up to five failing held symbols on 207 and never leaks internal error details', async () => {
    answering(207, {
      unpricedHeld: [
        { symbol: 'AAPL', reason: 'https://internal.secret/token=abc 500', neverPriced: false },
        { symbol: 'SNN.RO', reason: 'stack trace', neverPriced: true },
        { symbol: 'AAPL', reason: 'duplicate', neverPriced: false },
        { symbol: '<script>alert(1)</script>', reason: 'bad', neverPriced: true },
        { symbol: '../etc/passwd', reason: 'bad', neverPriced: true },
      ],
      quotesFailed: 2,
      quotesRejected: 0,
      partial: false,
      errors: ['tenant 99: secret upstream trace'],
    })

    const result = await refreshPrices(env, 7)
    expect(result.state).toBe('partial')
    expect(result.message).toContain('AAPL, SNN.RO')
    expect(result.message).not.toContain('internal.secret')
    expect(result.message).not.toContain('tenant 99')
    expect(result.message).not.toContain('<script>')
    expect(result.message).not.toContain('etc/passwd')
  })

  it('caps named symbols at five and summarizes the remainder', async () => {
    answering(207, {
      unpricedHeld: ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG'].map((symbol) => ({
        symbol,
        reason: 'network',
        neverPriced: false,
      })),
      quotesFailed: 7,
      quotesRejected: 0,
      partial: true,
    })

    const result = await refreshPrices(env, 7)
    expect(result.state).toBe('partial')
    expect(result.message).toContain('ran out of time')
    expect(result.message).toContain('AAA, BBB, CCC, DDD, EEE and 2 more')
    expect(result.message).not.toContain('FFF')
  })

  it('reports partial deadline expiry and rejected quotes cleanly when unpricedHeld is empty', async () => {
    answering(207, { unpricedHeld: [], quotesFailed: 0, quotesRejected: 0, partial: true })
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'partial',
      message:
        'The refresh ran out of time before finishing every holding. The figures below are the ones that did arrive.',
    })

    answering(207, { unpricedHeld: [], quotesFailed: 0, quotesRejected: 2, partial: false })
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'partial',
      message:
        'The refresh ran, but 2 quotes were held back for safety. The figures below are the ones that did arrive.',
    })

    answering(207, 'not json')
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'partial',
      message:
        'The refresh ran, but some symbols failed. The figures below are the ones that did arrive.',
    })
  })

  it('surfaces deferredHeldCount on 207 alone and alongside unpriced symbols', async () => {
    answering(207, {
      unpricedHeld: [],
      quotesFailed: 0,
      quotesRejected: 0,
      deferredHeldCount: 1,
      partial: false,
      perTenant: [{ owner: 7 }],
    })
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'partial',
      message:
        'The refresh ran, and one holding was deferred to the next refresh. The figures below are the ones that did arrive.',
    })

    answering(207, {
      unpricedHeld: [],
      quotesFailed: 0,
      quotesRejected: 0,
      deferredHeldCount: 12,
      partial: false,
      perTenant: [{ owner: 7 }],
    })
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'partial',
      message:
        'The refresh ran, and 12 holdings were deferred to the next refresh. The figures below are the ones that did arrive.',
    })

    answering(207, {
      unpricedHeld: [{ symbol: 'AAPL', reason: 'network', neverPriced: false }],
      quotesFailed: 1,
      quotesRejected: 0,
      deferredHeldCount: 4,
      partial: false,
      perTenant: [{ owner: 7 }],
    })
    expect(await refreshPrices(env, 7)).toEqual({
      state: 'partial',
      message:
        'The refresh ran, but could not price AAPL. 4 holdings were deferred to the next refresh. The figures below are the ones that did arrive.',
    })
  })

  it('refuses to display unpricedHeld symbols on 207 when perTenant does not match the requesting owner', async () => {
    // Mismatched single tenant
    answering(207, {
      unpricedHeld: [{ symbol: 'SECRET', reason: 'network', neverPriced: false }],
      quotesFailed: 1,
      quotesRejected: 0,
      deferredHeldCount: 3,
      partial: false,
      perTenant: [{ owner: 99 }],
    })
    const mismatched = await refreshPrices(env, 7)
    expect(mismatched.state).toBe('partial')
    expect(mismatched.message).not.toContain('SECRET')
    expect(mismatched.message).not.toContain('deferred')

    // Fleet summary with multiple tenants
    answering(207, {
      unpricedHeld: [{ symbol: 'FLEETSYM', reason: 'network', neverPriced: false }],
      quotesFailed: 1,
      quotesRejected: 0,
      partial: false,
      perTenant: [{ owner: 7 }, { owner: 8 }],
    })
    const fleet = await refreshPrices(env, 7)
    expect(fleet.state).toBe('partial')
    expect(fleet.message).not.toContain('FLEETSYM')

    // Empty perTenant list
    answering(207, {
      unpricedHeld: [{ symbol: 'EMPTY', reason: 'network', neverPriced: false }],
      quotesFailed: 1,
      quotesRejected: 0,
      partial: false,
      perTenant: [],
    })
    const empty = await refreshPrices(env, 7)
    expect(empty.state).toBe('partial')
    expect(empty.message).not.toContain('EMPTY')
  })
})

describe('refreshAfterSave', () => {
  it('skips /api/users/me when the owner id is already known and uses the auto rate-limit key', async () => {
    const sent = answering(200)
    const cmsFetch = vi.fn()
    const keys: string[] = []
    const testEnv = {
      ...env,
      CMS: { fetch: cmsFetch },
      REFRESH_LIMITER: {
        limit: ({ key }: { key: string }) => {
          keys.push(key)
          return Promise.resolve({ success: true })
        },
      },
    } as unknown as Env

    await refreshAfterSave(testEnv, 42)
    expect(cmsFetch).not.toHaveBeenCalled()
    expect(keys).toEqual(['refresh-auto:42'])
    expect(sent).toHaveLength(1)
    expect(await sent[0]?.request.json()).toEqual({ owner: 42 })
  })

  describe('given only the request', () => {
    const save = async (answer: Response) => {
      const sent = answering(200)
      const cmsFetch = vi.fn<(url: string) => Promise<Response>>().mockResolvedValue(answer)
      await refreshAfterSave(
        { ...env, CMS: { fetch: cmsFetch } } as unknown as Env,
        new Request('https://portofoliu.app/holdings/new', {
          headers: { Cookie: '__Host-payload-token=session' },
        }),
      )
      return { asked: cmsFetch.mock.calls.map(([url]) => new URL(url).pathname), sent }
    }

    it('refreshes for the member the CMS says is signed in', async () => {
      const { asked, sent } = await save(
        Response.json({
          user: { id: 42, email: 'member@example.invalid', role: 'member', status: 'active' },
        }),
      )

      expect(asked).toEqual(['/api/users/me'])
      expect(sent).toHaveLength(1)
      expect(await sent[0]?.request.json()).toEqual({ owner: 42 })
    })

    it('refreshes nothing, and fails nothing, when the CMS is down', async () => {
      const { asked, sent } = await save(new Response('down', { status: 503 }))

      expect(asked).toEqual(['/api/users/me'])
      expect(sent).toHaveLength(0)
    })
  })
})

describe('shouldRefreshHoldingEdit', () => {
  const openFeed = {
    closedAt: null,
    valuation: 'price-feed',
    lifecycle: 'active' as const,
    symbol: 'AAPL',
  }

  it('refreshes when symbol changes, valuation switches to price-feed, or lifecycle revives from delisted', () => {
    expect(
      shouldRefreshHoldingEdit(openFeed, {
        valuation: 'price-feed',
        lifecycle: 'active',
        symbol: 'MSFT',
      }),
    ).toBe(true)

    expect(
      shouldRefreshHoldingEdit(
        { closedAt: null, valuation: 'manual', lifecycle: 'active', symbol: null },
        { valuation: 'price-feed', lifecycle: 'active', symbol: 'AAPL' },
      ),
    ).toBe(true)

    expect(
      shouldRefreshHoldingEdit(
        { closedAt: null, valuation: 'price-feed', lifecycle: 'delisted', symbol: 'AAPL' },
        { valuation: 'price-feed', lifecycle: 'active', symbol: 'AAPL' },
      ),
    ).toBe(true)
  })

  it('does not waste refresh quota on notes/quantity edits, closed holdings, or delisted holdings', () => {
    expect(
      shouldRefreshHoldingEdit(openFeed, {
        valuation: 'price-feed',
        lifecycle: 'active',
        symbol: 'AAPL',
      }),
    ).toBe(false)

    expect(
      shouldRefreshHoldingEdit(
        { ...openFeed, closedAt: '2026-01-01T00:00:00.000Z' },
        { valuation: 'price-feed', lifecycle: 'active', symbol: 'MSFT' },
      ),
    ).toBe(false)

    expect(
      shouldRefreshHoldingEdit(openFeed, {
        valuation: 'price-feed',
        lifecycle: 'delisted',
        symbol: 'MSFT',
      }),
    ).toBe(false)

    expect(
      shouldRefreshHoldingEdit(openFeed, {
        valuation: 'manual',
        lifecycle: 'active',
        symbol: null,
      }),
    ).toBe(false)
  })
})

describe('shouldRefreshHoldingReopen', () => {
  it('returns true only for previously closed, non-delisted price-feed holdings with a symbol', () => {
    expect(
      shouldRefreshHoldingReopen({
        closedAt: '2026-05-01T00:00:00.000Z',
        valuation: 'price-feed',
        lifecycle: 'active',
        symbol: 'AAPL',
      }),
    ).toBe(true)

    expect(
      shouldRefreshHoldingReopen({
        closedAt: '2026-05-01T00:00:00.000Z',
        valuation: 'price-feed',
        lifecycle: 'suspended',
        symbol: 'AAPL',
      }),
    ).toBe(true)

    expect(
      shouldRefreshHoldingReopen({
        closedAt: null,
        valuation: 'price-feed',
        lifecycle: 'active',
        symbol: 'AAPL',
      }),
    ).toBe(false)

    expect(
      shouldRefreshHoldingReopen({
        closedAt: '2026-05-01T00:00:00.000Z',
        valuation: 'manual',
        lifecycle: 'active',
        symbol: null,
      }),
    ).toBe(false)

    expect(
      shouldRefreshHoldingReopen({
        closedAt: '2026-05-01T00:00:00.000Z',
        valuation: 'price-feed',
        lifecycle: 'delisted',
        symbol: 'OLD',
      }),
    ).toBe(false)
  })
})

describe('post-save refresh triggers across routes', () => {
  function makeContext(
    cmsHandler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  ) {
    const waited: Promise<unknown>[] = []
    const cms = vi.fn(cmsHandler)
    const testEnv = {
      ...env,
      CMS: { fetch: cms },
    } as unknown as Env
    const context = new RouterContextProvider()
    context.set(cloudflareContext, {
      env: testEnv,
      ctx: {
        waitUntil: (promise: Promise<unknown>) => {
          waited.push(promise)
        },
      } as unknown as ExecutionContext,
    })
    return { context, cms, waited }
  }

  function actionArgs<Params extends Record<string, string>>(
    path: string,
    pattern: string,
    fields: Record<string, string>,
    params: Params,
    context: RouterContextProvider,
  ) {
    const request = new Request(`https://portofoliu.app${path}`, {
      method: 'POST',
      headers: {
        Cookie: '__Host-payload-token=session',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(fields),
    })
    return { request, url: new URL(request.url), params, context, pattern }
  }

  it('fires refreshAfterSave on holdings.new only for non-delisted price-feed holdings', async () => {
    const sent = answering(200)
    const { context, waited } = makeContext(() => Response.json({ doc: { id: 12, owner: 7 } }))

    await expect(
      newHoldingAction(
        actionArgs(
          '/holdings/new',
          '/holdings/new',
          {
            name: 'Apple',
            kind: 'stock',
            valuation: 'price-feed',
            lifecycle: 'active',
            symbol: 'AAPL',
            feedQuantity: '5',
          },
          {},
          context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })

    await Promise.all(waited)
    expect(waited).toHaveLength(1)
    expect(sent).toHaveLength(1)

    const delisted = makeContext(() => Response.json({ doc: { id: 13, owner: 7 } }))
    await expect(
      newHoldingAction(
        actionArgs(
          '/holdings/new',
          '/holdings/new',
          {
            name: 'OldCo',
            kind: 'stock',
            valuation: 'price-feed',
            lifecycle: 'delisted',
            symbol: 'OLD',
            feedQuantity: '5',
          },
          {},
          delisted.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    expect(delisted.waited).toHaveLength(0)
  })

  it('skips refreshAfterSave on holdings.$id.edit for notes/quantity edits and fires on symbol change', async () => {
    const sent = answering(200)
    const storedDoc = {
      id: 9,
      owner: 7,
      valuation: 'price-feed',
      lifecycle: 'active',
      symbol: 'AAPL',
      closedAt: null,
      manualValue: null,
    }
    const unchanged = makeContext((url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 9, owner: 7 } })
      }
      if (url.includes('/api/holdings/9')) {
        return Response.json(storedDoc)
      }
      return Response.json({})
    })

    await expect(
      editHoldingAction(
        actionArgs(
          '/holdings/9/edit',
          '/holdings/:id/edit',
          {
            name: 'Apple renamed',
            kind: 'stock',
            valuation: 'price-feed',
            lifecycle: 'active',
            symbol: 'AAPL',
            feedQuantity: '12',
            notes: 'bought more',
          },
          { id: '9' },
          unchanged.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    expect(unchanged.waited).toHaveLength(0)

    const changed = makeContext((_url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 9, owner: 7 } })
      }
      return Response.json(storedDoc)
    })

    await expect(
      editHoldingAction(
        actionArgs(
          '/holdings/9/edit',
          '/holdings/:id/edit',
          {
            name: 'Apple',
            kind: 'stock',
            valuation: 'price-feed',
            lifecycle: 'active',
            symbol: 'MSFT',
            feedQuantity: '12',
          },
          { id: '9' },
          changed.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    await Promise.all(changed.waited)
    expect(changed.waited).toHaveLength(1)
    expect(sent).toHaveLength(1)
  })

  it('fires refreshAfterSave when reopening an eligible price-feed holding from both holdings and holdings.$id.edit', async () => {
    const sent = answering(200)
    const closedFeedDoc = {
      id: 14,
      owner: 7,
      name: 'Apple',
      kind: 'stock',
      valuation: 'price-feed',
      lifecycle: 'active',
      symbol: 'AAPL',
      quantity: 5,
      closedAt: '2026-05-01T00:00:00.000Z',
      manualValue: null,
    }
    const closedManualDoc = {
      id: 15,
      owner: 7,
      name: 'Cash',
      kind: 'cash',
      valuation: 'manual',
      lifecycle: 'active',
      symbol: null,
      quantity: 1,
      closedAt: '2026-05-01T00:00:00.000Z',
      manualValue: { amount: 100, currency: 'EUR' },
    }
    const closedDelistedDoc = {
      ...closedFeedDoc,
      id: 16,
      lifecycle: 'delisted',
    }

    // Reopen from /holdings/:id/edit -> refreshes for eligible feed holding
    const editReopen = makeContext((_url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 14, owner: 7 } })
      }
      return Response.json(closedFeedDoc)
    })
    await expect(
      editHoldingAction(
        actionArgs(
          '/holdings/14/edit',
          '/holdings/:id/edit',
          { intent: 'reopen' },
          { id: '14' },
          editReopen.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    await Promise.all(editReopen.waited)
    expect(editReopen.waited).toHaveLength(1)
    expect(sent).toHaveLength(1)

    // Reopen from /holdings -> refreshes for eligible feed holding
    const listReopen = makeContext((_url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 14, owner: 7 } })
      }
      return Response.json(closedFeedDoc)
    })
    await expect(
      holdingsAction(
        actionArgs(
          '/holdings',
          '/holdings',
          { id: '14', intent: 'reopen' },
          {},
          listReopen.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    await Promise.all(listReopen.waited)
    expect(listReopen.waited).toHaveLength(1)
    expect(sent).toHaveLength(2)

    // Reopening a manual holding from /holdings does not trigger refresh
    const manualReopen = makeContext((_url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 15, owner: 7 } })
      }
      return Response.json(closedManualDoc)
    })
    await expect(
      holdingsAction(
        actionArgs(
          '/holdings',
          '/holdings',
          { id: '15', intent: 'reopen' },
          {},
          manualReopen.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    expect(manualReopen.waited).toHaveLength(0)

    // Reopening a delisted holding from /holdings/:id/edit does not trigger refresh
    const delistedReopen = makeContext((_url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 16, owner: 7 } })
      }
      return Response.json(closedDelistedDoc)
    })
    await expect(
      editHoldingAction(
        actionArgs(
          '/holdings/16/edit',
          '/holdings/:id/edit',
          { intent: 'reopen' },
          { id: '16' },
          delistedReopen.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    expect(delistedReopen.waited).toHaveLength(0)
    expect(sent).toHaveLength(2)
  })

  it('fires refreshAfterSave on research.new and research.$id.edit only when quoteSymbol is new or changed', async () => {
    const sent = answering(200)
    const created = makeContext((url, init) => {
      if (init?.method === 'POST' && url.includes('/api/research')) {
        return Response.json({ doc: { id: 4, owner: 7 } })
      }
      return Response.json({ docs: [] })
    })

    await expect(
      newResearchAction(
        actionArgs(
          '/research/new',
          '/research/new',
          {
            company: 'ASML',
            quoteSymbol: 'ASML.AS',
            status: 'watchlist',
          },
          {},
          created.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    await Promise.all(created.waited)
    expect(created.waited).toHaveLength(1)
    expect(sent).toHaveLength(1)

    const editSame = makeContext((url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 4, owner: 7 } })
      }
      if (url.includes('/api/research/4')) {
        return Response.json({ id: 4, owner: 7, quoteSymbol: 'ASML.AS' })
      }
      return Response.json({ docs: [] })
    })
    await expect(
      editResearchAction(
        actionArgs(
          '/research/4/edit',
          '/research/:id/edit',
          {
            company: 'ASML Holding',
            quoteSymbol: 'ASML.AS',
            status: 'researching',
          },
          { id: '4' },
          editSame.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    expect(editSame.waited).toHaveLength(0)

    const editChanged = makeContext((url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 4, owner: 7 } })
      }
      if (url.includes('/api/research/4')) {
        return Response.json({ id: 4, owner: 7, quoteSymbol: 'ASML.AS' })
      }
      return Response.json({ docs: [] })
    })
    await expect(
      editResearchAction(
        actionArgs(
          '/research/4/edit',
          '/research/:id/edit',
          {
            company: 'ASML Holding',
            quoteSymbol: 'ASML',
            status: 'researching',
          },
          { id: '4' },
          editChanged.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    await Promise.all(editChanged.waited)
    expect(editChanged.waited).toHaveLength(1)
    expect(sent).toHaveLength(2)
  })

  it('fires refreshAfterSave on settings when baseCurrency changes and skips it when unchanged', async () => {
    const sent = answering(200)
    const baseFields = {
      intent: 'ledger',
      priceStaleAfterMinutes: '120',
      fxStaleAfterHours: '36',
      manualValueStaleAfterDays: '180',
      ledgerUpsideBasis: 'point',
      anchoringStreakThreshold: '3',
      timeZone: 'UTC',
    }
    const sameCurrency = makeContext((url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 1, owner: 7 } })
      }
      if (url.includes('/api/user-settings/mine')) {
        return Response.json({ id: 1, owner: 7, baseCurrency: 'EUR' })
      }
      return Response.json({})
    })

    await expect(
      settingsAction(
        actionArgs(
          '/settings',
          '/settings',
          { ...baseFields, baseCurrency: 'EUR' },
          {},
          sameCurrency.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    expect(sameCurrency.waited).toHaveLength(0)

    const changedCurrency = makeContext((url, init) => {
      if (init?.method === 'PATCH') {
        return Response.json({ doc: { id: 1, owner: 7 } })
      }
      if (url.includes('/api/user-settings/mine')) {
        return Response.json({ id: 1, owner: 7, baseCurrency: 'EUR' })
      }
      return Response.json({})
    })

    await expect(
      settingsAction(
        actionArgs(
          '/settings',
          '/settings',
          { ...baseFields, baseCurrency: 'USD' },
          {},
          changedCurrency.context,
        ),
      ),
    ).rejects.toMatchObject({ status: 302 })
    await Promise.all(changedCurrency.waited)
    expect(changedCurrency.waited).toHaveLength(1)
    expect(sent).toHaveLength(1)
  })
})
