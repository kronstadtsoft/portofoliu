const D1_IN_VALUES = 98

const SYMBOLS = Array.from({ length: 120 }, (_, index) => `S${String(index + 1).padStart(3, '0')}`)

const priceRow = (symbol: string, price: number, fetchedAt: string) => ({
  id: 1,
  symbol,
  price,
  currency: 'USD',
  source: 'yahoo',
  fetchedAt,
  checkedAt: '2026-08-01T01:00:00.000Z',
})

type PriceRow = ReturnType<typeof priceRow>

const twoGenerations = (newer: string, older: string): readonly PriceRow[] => [
  ...SYMBOLS.map((symbol, index) => priceRow(symbol, index + 1, newer)),
  ...SYMBOLS.map((symbol) => priceRow(symbol, 0, older)),
]

const answerFrom = (
  rows: readonly PriceRow[],
  search: URLSearchParams,
): readonly PriceRow[] | null => {
  const wanted = search.get('where[symbol][in]')?.split(',') ?? []

  return wanted.length > D1_IN_VALUES
    ? null
    : rows.filter((row) => wanted.includes(row.symbol)).slice(0, Number(search.get('limit')))
}

export { answerFrom, priceRow, SYMBOLS, twoGenerations }
