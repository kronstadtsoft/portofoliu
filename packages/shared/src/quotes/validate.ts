import type { ChainOutcome, SourceAttempt } from './chain'
import { describeAttempts } from './chain'

type SymbolVerdict = 'resolved' | 'unknown' | 'unreachable'

const VERDICT_STATUSES: ReadonlySet<number> = new Set([400, 404, 410])

const statusIsAVerdict = (status: number | null): boolean =>
  status !== null && VERDICT_STATUSES.has(status)

const sourceSpoke = (attempt: SourceAttempt): boolean => {
  if (attempt.kind === 'http') {
    return statusIsAVerdict(attempt.status)
  }

  return attempt.kind !== 'network' && attempt.kind !== 'parse'
}

const isUnsupportedCurrencyOutcome = (outcome: ChainOutcome): boolean =>
  outcome.quote === null &&
  outcome.attempts.length > 0 &&
  outcome.attempts.some((attempt) => attempt.kind === 'unknown-currency') &&
  outcome.attempts.every(
    (attempt) => attempt.kind === 'unknown-currency' || attempt.kind === 'unsupported',
  )

const verdictFor = (outcome: ChainOutcome): SymbolVerdict => {
  if (outcome.quote !== null) {
    return 'resolved'
  }

  if (outcome.attempts.length === 0) {
    return 'unreachable'
  }

  return outcome.attempts.every(sourceSpoke) ? 'unknown' : 'unreachable'
}

const unsupportedCurrencyMessage = (symbol: string, outcome: ChainOutcome): string =>
  `The symbol ${symbol} is priced in a currency this portfolio does not support yet. ` +
  `What the sources said: ${describeAttempts(outcome.attempts)}`

const unknownSymbolMessage = (symbol: string, outcome: ChainOutcome): string => {
  if (isUnsupportedCurrencyOutcome(outcome)) {
    return unsupportedCurrencyMessage(symbol, outcome)
  }

  return (
    `No price source recognises the symbol ${symbol}. Check the spelling and the market suffix — ` +
    `Yahoo's dialect is what this reads: AAPL, ASML.AS, TLV.RO, GC=F. ` +
    `What the sources said: ${describeAttempts(outcome.attempts)}`
  )
}

const unreachableSymbolMessage = (
  symbol: string,
  outcome: ChainOutcome,
  noun = 'holding',
): string =>
  `the ${noun} carrying ${symbol} was saved without the symbol being checked — a price source ` +
  `could not be reached: ${describeAttempts(outcome.attempts)}`

export type { SymbolVerdict }
export {
  isUnsupportedCurrencyOutcome,
  unknownSymbolMessage,
  unreachableSymbolMessage,
  unsupportedCurrencyMessage,
  verdictFor,
}
