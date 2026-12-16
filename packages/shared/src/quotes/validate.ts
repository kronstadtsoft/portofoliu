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

const verdictFor = (outcome: ChainOutcome): SymbolVerdict => {
  if (outcome.quote !== null) {
    return 'resolved'
  }

  return outcome.attempts.every(sourceSpoke) ? 'unknown' : 'unreachable'
}

const unknownSymbolMessage = (symbol: string, outcome: ChainOutcome): string =>
  `No price source recognises the symbol ${symbol}. Check the spelling and the market suffix — ` +
  `Yahoo's dialect is what this reads: AAPL, ASML.AS, TLV.RO, GC=F. ` +
  `What the sources said: ${describeAttempts(outcome.attempts)}`

const unreachableSymbolMessage = (symbol: string, outcome: ChainOutcome): string =>
  `the holding carrying ${symbol} was saved without the symbol being checked — a price source ` +
  `could not be reached: ${describeAttempts(outcome.attempts)}`

export type { SymbolVerdict }
export { unknownSymbolMessage, unreachableSymbolMessage, verdictFor }
