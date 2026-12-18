import type { PayloadRequest } from 'payload'
import { findOwnRows } from '../fields/owner'

const OWNED_SYMBOLS = 'ownedSymbols'

/** The symbols a member's holdings and research notes carry, read once per request. */
const ownedSymbols = async (req: PayloadRequest, owner: number): Promise<ReadonlySet<string>> => {
  const cached = req.context[OWNED_SYMBOLS]
  if (cached instanceof Set) {
    return cached as ReadonlySet<string>
  }
  const [holdings, research] = await Promise.all([
    findOwnRows(
      req,
      'holdings',
      { and: [{ owner: { equals: owner } }, { symbol: { exists: true } }] },
      { symbol: true },
    ),
    findOwnRows(
      req,
      'research',
      { and: [{ owner: { equals: owner } }, { quoteSymbol: { exists: true } }] },
      { quoteSymbol: true },
    ),
  ])
  const symbols = new Set<string>()
  for (const value of [
    ...holdings.map((row) => row['symbol']),
    ...research.map((row) => row['quoteSymbol']),
  ]) {
    if (typeof value === 'string' && value.trim() !== '') {
      symbols.add(value.trim())
    }
  }
  req.context[OWNED_SYMBOLS] = symbols
  return symbols
}

export { ownedSymbols }
