import type { StockSplit } from '@portfolio/shared'
import { listHoldingVersions, readMarket, toHolding } from './cms-docs.server'
import { asRecord } from './cms-json'
import type { CmsReader } from './cms-read.server'
import { writeDoc } from './ledger-write.server'
import type { FormFailure } from './payload-errors'
import { resolveSplitAnswer, type SplitAnswerRefusal, type SplitIntent } from './split-notices'

export type SplitAnswered =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: SplitAnswerRefusal }
  | { readonly ok: false; readonly failure: FormFailure }

/**
 * Saves what the member says about a split. `shown` is the quantity they were asked about: over
 * one edited since, the split could be counted twice. An undo checks the history instead.
 */
export async function answerSplit(
  cms: CmsReader,
  id: string,
  splitAt: StockSplit['at'],
  intent: SplitIntent,
  shown: number,
): Promise<SplitAnswered> {
  const record = asRecord(await cms.readMaybe(`/api/holdings/${id}?depth=0`))
  const holding = record === null ? null : toHolding(record)
  if (holding === null || holding.symbol === null) {
    return { ok: false, reason: 'stale' }
  }
  if (intent !== 'split-undo' && shown !== holding.quantity) {
    return { ok: false, reason: 'stale' }
  }
  const [{ splits }, versions] = await Promise.all([
    readMarket(cms, [holding.symbol], { rates: false }),
    intent === 'split-undo' ? listHoldingVersions(cms, id) : Promise.resolve(null),
  ])
  const answer = resolveSplitAnswer(holding, splits.get(holding.symbol), splitAt, intent, versions)
  if (!answer.ok) {
    return answer
  }
  const { quantity, splitDecisions, splitRatios } = answer
  const saved = await writeDoc(
    cms,
    `/api/holdings/${id}`,
    'PATCH',
    { quantity, splitDecisions, splitRatios },
    { editedFrom: holding.updatedAt ?? '' },
  )
  if (saved.ok) {
    return { ok: true }
  }
  return saved.current === null
    ? { ok: false, failure: saved.failure }
    : { ok: false, reason: 'stale' }
}
