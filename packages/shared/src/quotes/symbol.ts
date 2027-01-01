const SAFE_SYMBOL_SHAPE = /^[A-Za-z0-9.=^_-]{1,24}$/

const isSafeQuoteSymbol = (symbol: string): boolean =>
  SAFE_SYMBOL_SHAPE.test(symbol) && !symbol.includes('..')

export { isSafeQuoteSymbol }
