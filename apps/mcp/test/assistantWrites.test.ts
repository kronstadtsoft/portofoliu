import { MCP_ORIGIN } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { mcpHandler } from '../src/server'
import { executionContext } from './fakes/bindings'
import { type Call, fakeCms, page, type Reply, written } from './fakes/cms'
import { called, jsonOf, textOf, toolsAnswering } from './fakes/server'

const REQUEST_ID = 'f2c1a8f0-7d2e-4c55-9a51-0b3e1d2c4f6a'

const STAMP = '2026-08-07T08:00:00.000Z'

describe('a create that carries a requestId', () => {
  it('stores it with the row on the first attempt', async () => {
    const { cms, tools } = toolsAnswering((call) =>
      call.method === 'POST' ? written({ id: 40, name: 'VWCE' }) : page([]),
    )

    const answer = jsonOf(
      await called(tools, 'upsert_holding', { name: 'VWCE', requestId: REQUEST_ID }),
    ) as { operation: string }

    expect(answer.operation).toBe('created')
    expect(cms.calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      requestId: REQUEST_ID,
    })
  })

  it('returns the row the first attempt made, and creates nothing, when repeated', async () => {
    const { cms, tools } = toolsAnswering((call) =>
      call.search.get('where[requestId][equals]') === REQUEST_ID
        ? page([{ id: 40, name: 'VWCE' }])
        : page([]),
    )

    const answer = jsonOf(
      await called(tools, 'upsert_account', {
        name: 'IBKR',
        currency: 'EUR',
        requestId: REQUEST_ID,
      }),
    ) as { operation: string; doc: { id: number } }

    expect(answer).toMatchObject({ operation: 'already-created', doc: { id: 40 } })
    expect(cms.calls.some((call) => call.method === 'POST')).toBe(false)
  })

  // D1 reports the (owner, requestId) unique violation as an unhandled error, so the CMS answers
  // 500 with nothing that names the field.
  const UNIQUE_VIOLATION: Reply = {
    status: 500,
    body: { errors: [{ message: 'Something went wrong.' }] },
  }

  it('finds the row a concurrent attempt made when the store refuses the duplicate', async () => {
    let saved = false
    const { tools } = toolsAnswering((call): Reply => {
      if (call.method === 'POST') {
        saved = true
        return UNIQUE_VIOLATION
      }
      return saved ? page([{ id: 11, rule: 'crosses-below' }]) : page([])
    })

    const answer = jsonOf(
      await called(tools, 'manage_alert', { researchId: 3, requestId: REQUEST_ID }),
    ) as { operation: string; doc: { id: number } }

    expect(answer).toMatchObject({ operation: 'already-created', doc: { id: 11 } })
  })

  it('reports a failed create as failed when no attempt saved the row', async () => {
    const { cms, tools } = toolsAnswering((call) =>
      call.method === 'POST' ? UNIQUE_VIOLATION : page([]),
    )

    const result = await called(tools, 'upsert_account', {
      name: 'IBKR',
      currency: 'EUR',
      requestId: REQUEST_ID,
    })

    expect(result.isError).toBe(true)
    expect(cms.calls.filter((call) => call.method === 'GET')).toHaveLength(2)
  })

  it('is refused on an update', async () => {
    const { cms, tools } = toolsAnswering(() => page([]))
    const result = await called(tools, 'upsert_holding', { id: 4, requestId: REQUEST_ID })

    expect(result.isError).toBe(true)
    expect(cms.calls).toHaveLength(0)
  })
})

describe('a quantity change that states what it was computed from', () => {
  const holdingAt =
    (quantity: number) =>
    (call: Call): Reply => {
      if (call.method === 'GET' && call.path === '/api/holdings/40') {
        return { body: { id: 40, quantity, updatedAt: STAMP } }
      }
      return call.method === 'PATCH' ? written({ id: 40, quantity: 52 }) : page([])
    }

  it('saves only over the version it read', async () => {
    const { cms, tools } = toolsAnswering(holdingAt(40))
    const result = await called(tools, 'upsert_holding', {
      id: 40,
      quantity: 52,
      expectedQuantity: 40,
    })
    const patch = cms.calls.find((call) => call.method === 'PATCH')

    expect(result.isError ?? false).toBe(false)
    expect(patch?.body).toEqual({ quantity: 52 })
    expect(patch?.editedFrom).toBe(STAMP)
  })

  it('saves nothing when the holding changed in the meantime, and says what it holds now', async () => {
    const { cms, tools } = toolsAnswering(holdingAt(45))
    const result = await called(tools, 'upsert_holding', {
      id: 40,
      quantity: 52,
      expectedQuantity: 40,
    })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('now holds 45 units')
    expect(cms.calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('saves nothing when a change lands between the check and the write', async () => {
    const { tools } = toolsAnswering((call) =>
      call.method === 'PATCH'
        ? { status: 409, body: { errors: [{ message: 'stale' }] } }
        : holdingAt(40)(call),
    )
    const result = await called(tools, 'upsert_holding', {
      id: 40,
      quantity: 52,
      expectedQuantity: 40,
    })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('Nothing was saved')
  })
})

describe('a symbol the CMS could not confirm', () => {
  const logging =
    (failed: boolean) =>
    (call: Call): Reply => {
      if (call.path === '/api/price-fetch-log') {
        return page(failed ? [{ id: 1, symbol: 'NOPE.ZZ', ok: false, source: 'cms' }] : [])
      }
      return written({ id: 7, valuation: 'price-feed', symbol: 'NOPE.ZZ' })
    }

  it('comes back as a warning with the saved holding row', async () => {
    const { tools } = toolsAnswering(logging(true))
    const answer = jsonOf(
      await called(tools, 'upsert_holding', {
        name: 'X',
        valuation: 'price-feed',
        symbol: 'NOPE.ZZ',
      }),
    ) as { saved: boolean; warnings: string[] }

    expect(answer.saved).toBe(true)
    expect(answer.warnings[0]).toContain('NOPE.ZZ could not be confirmed')
    expect(answer.warnings[0]).toContain('missing-price')
  })

  it('uses research-appropriate warning wording without mentioning missing-price', async () => {
    const { tools } = toolsAnswering(logging(true))
    const answer = jsonOf(
      await called(tools, 'record_research_note', { company: 'X', quoteSymbol: 'NOPE.ZZ' }),
    ) as { saved: boolean; warnings: string[] }

    expect(answer.saved).toBe(true)
    expect(answer.warnings[0]).toContain('NOPE.ZZ could not be confirmed')
    expect(answer.warnings[0]).not.toContain('missing-price')
  })

  it('trims symbol on upsert_holding and quoteSymbol on record_research_note before sending to CMS', async () => {
    const { cms, tools } = toolsAnswering(logging(false))

    await called(tools, 'upsert_holding', {
      name: 'Apple',
      valuation: 'price-feed',
      symbol: '  AAPL  ',
    })
    await called(tools, 'record_research_note', { company: 'Apple', quoteSymbol: '  AAPL  ' })

    expect(cms.calls.find((call) => call.path === '/api/holdings')?.body).toMatchObject({
      symbol: 'AAPL',
    })
    expect(cms.calls.find((call) => call.path === '/api/research')?.body).toMatchObject({
      quoteSymbol: 'AAPL',
    })
  })

  it('skips the price-fetch-log check when saving a delisted holding or when no symbol was given', async () => {
    const { cms, tools } = toolsAnswering((call) => {
      if (call.path === '/api/holdings/7') {
        return written({ id: 7, valuation: 'price-feed', lifecycle: 'delisted', symbol: 'XLM.L' })
      }
      return logging(true)(call)
    })

    await called(tools, 'upsert_holding', { id: 7, lifecycle: 'delisted', symbol: 'XLM.L' })
    await called(tools, 'upsert_holding', { id: 7, symbol: 'XLM.L' })
    await called(tools, 'upsert_holding', { id: 8, quantity: 10 })
    await called(tools, 'record_research_note', { id: 9, company: 'ASML' })

    expect(cms.calls.some((call) => call.path === '/api/price-fetch-log')).toBe(false)
  })

  it('adds no warning when the symbol was confirmed', async () => {
    const { tools } = toolsAnswering(logging(false))
    const answer = jsonOf(
      await called(tools, 'record_research_note', { company: 'X', quoteSymbol: 'NOPE.ZZ' }),
    ) as Record<string, unknown>

    expect('warnings' in answer).toBe(false)
  })
})

describe('amounts', () => {
  it('refuses one large enough to overflow the net worth sum', () => {
    const { tools } = toolsAnswering(() => page([]))

    expect(() =>
      tools.get('upsert_holding')?.call({
        name: 'Y',
        manualValue: { amount: 1e308, currency: 'EUR' },
      }),
    ).toThrow()
  })
})

describe('browser clients', () => {
  const fromOrigin = (origin: string): Promise<Response> =>
    mcpHandler.fetch(
      new Request(`${MCP_ORIGIN}/mcp`, {
        method: 'POST',
        headers: {
          origin,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': '2026-07-28',
          'Mcp-Method': 'tools/list',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/list',
          params: {
            _meta: {
              'io.modelcontextprotocol/protocolVersion': '2026-07-28',
              'io.modelcontextprotocol/clientCapabilities': {},
            },
          },
        }),
      }),
      { CMS: fakeCms(() => page([])).fetcher } as unknown as Env,
      executionContext({ key: `pat_${'b'.repeat(43)}`, keyId: 1, scope: 'read' }),
    )

  it.each(['https://claude.ai', 'https://chatgpt.com'])('are served from %s', async (origin) => {
    expect((await fromOrigin(origin)).status).toBe(200)
  })

  it('are refused from any other web origin', async () => {
    expect((await fromOrigin('https://attacker.example')).status).toBe(403)
  })
})
