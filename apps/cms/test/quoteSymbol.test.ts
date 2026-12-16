import type { PayloadRequest } from 'payload'
import { describe, expect, it } from 'vitest'
import { Holdings } from '../src/collections/Holdings'
import { Research } from '../src/collections/Research'
import { capQuoteSymbols } from '../src/hooks/quota'
import {
  checkQuoteSymbolResolves,
  SYMBOL_SHAPE_MESSAGE,
  validateQuoteSymbol,
  wellFormedSymbol,
} from '../src/hooks/symbolCheck'
import { harness, never, outcome, quoted } from './fakes/symbolCheck'

const TEST_BUDGET_MS = 20

type HookArgs = Parameters<ReturnType<typeof checkQuoteSymbolResolves>>[0]

const checkNote = (
  resolve: Parameters<typeof checkQuoteSymbolResolves>[0],
  data: Record<string, unknown>,
  originalDoc?: Record<string, unknown>,
  req: PayloadRequest = harness().req,
) =>
  Promise.resolve().then(() =>
    checkQuoteSymbolResolves(
      resolve,
      TEST_BUDGET_MS,
    )({
      data,
      operation: originalDoc === undefined ? 'create' : 'update',
      originalDoc,
      req,
    } as unknown as HookArgs),
  )

describe('the shape of a price-feed symbol', () => {
  it('accepts the dialect the price sources read', () => {
    for (const symbol of [
      'AAPL',
      'ASML.AS',
      'TLV.RO',
      'GC=F',
      '^GSPC',
      'BRK-B',
      'EURUSD=X',
      'A_B',
    ]) {
      expect(wellFormedSymbol(symbol), symbol).toBe(true)
    }
  })

  it('refuses paths, queries, URLs, spaces and anything too long', () => {
    for (const symbol of [
      '../../etc',
      'A..B',
      'a/b',
      'AAPL?x=1',
      'https://evil.example',
      'AA PL',
      'A'.repeat(25),
      'AAPL%2F',
      'AAPL#',
    ]) {
      expect(wellFormedSymbol(symbol), symbol).toBe(false)
    }
  })

  it('is the field validator on both holdings.symbol and research.quoteSymbol', () => {
    const fieldOf = (fields: readonly unknown[], name: string) =>
      fields.find((field) => (field as { name?: string }).name === name) as { validate?: unknown }

    expect(fieldOf(Holdings.fields, 'symbol').validate).toBe(validateQuoteSymbol)
    expect(fieldOf(Research.fields, 'quoteSymbol').validate).toBe(validateQuoteSymbol)
  })

  it('lets an empty value through, which means no live quote', () => {
    expect(validateQuoteSymbol(null)).toBe(true)
    expect(validateQuoteSymbol(undefined)).toBe(true)
    expect(validateQuoteSymbol('')).toBe(true)
    expect(validateQuoteSymbol(' AAPL ')).toBe(true)
    expect(validateQuoteSymbol('..')).toBe(SYMBOL_SHAPE_MESSAGE)
    expect(validateQuoteSymbol('a/b')).toBe(SYMBOL_SHAPE_MESSAGE)
  })
})

describe('research.quoteSymbol against the price sources', () => {
  it('refuses a symbol no source recognises, as holdings do', async () => {
    await expect(
      checkNote((symbol) => Promise.resolve(outcome(symbol)), { quoteSymbol: 'NOTREAL123' }),
    ).rejects.toThrow()
  })

  it('accepts a symbol a source quotes', async () => {
    await expect(
      checkNote((symbol) => Promise.resolve(quoted(symbol)), { quoteSymbol: 'ASML.AS' }),
    ).resolves.toEqual({ quoteSymbol: 'ASML.AS' })
  })

  it('refuses a malformed symbol before any source is asked', async () => {
    await expect(checkNote(never, { quoteSymbol: 'x/../y' })).rejects.toThrow()
  })

  it('does not reach a source when an edit leaves the symbol alone or clears it', async () => {
    await expect(
      checkNote(never, { company: 'ASML' }, { quoteSymbol: 'ASML.AS' }),
    ).resolves.toEqual({ company: 'ASML' })
    await expect(
      checkNote(never, { quoteSymbol: null }, { quoteSymbol: 'ASML.AS' }),
    ).resolves.toEqual({ quoteSymbol: null })
  })

  it('checks the symbol again when an edit changes it', async () => {
    await expect(
      checkNote(
        (symbol) => Promise.resolve(outcome(symbol)),
        { quoteSymbol: 'ASMLL.AS' },
        { quoteSymbol: 'ASML.AS' },
      ),
    ).rejects.toThrow()
  })

  it('runs after the quote-symbol cap, which trims and normalises the value first', () => {
    const hooks = Research.hooks?.beforeValidate ?? []
    const capAt = hooks.indexOf(capQuoteSymbols)

    expect(capAt).toBeGreaterThan(-1)
    expect(hooks.length).toBeGreaterThan(capAt + 1)
  })
})
