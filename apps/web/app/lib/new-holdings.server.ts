import type { ImportAnswer } from '@portfolio/shared'
import { phrase } from '../i18n/text'
import type { HoldingDoc } from './cms-docs.server'
import type { CmsReader } from './cms-read.server'
import { PROBLEM_TEXT } from './holdings-import'
import { writeDoc } from './ledger-write.server'
import { log } from './log.server'
import { draftIdOf, type NewHolding, newHoldingRow } from './new-holdings'
import { type FormFailure, readFailure } from './payload-errors'
import type { ReadHistory } from './transactions-import'

const CONFLICT = 409

const NOT_CHECKED = phrase('The new holdings could not be checked. Try again in a moment.')

const IN_ACCOUNT = phrase(
  'This account already has a holding with that symbol or name. Pick it above instead.',
)

const NEEDS_SYMBOL = phrase(
  'Type its symbol, or add it by hand with its value and then check the list again.',
)

export const NOT_ADDED = phrase('Not saved: its holding could not be added.')

/** What adding the missing holdings would do. */
export interface Additions {
  readonly account: number | null
  /** Names what the ledger agreed to add. Empty while there is nothing to add or no answer. */
  readonly planKey: string
  /** Why a holding cannot be added, by its place in the list. */
  readonly problems: ReadonlyMap<number, string>
}

interface Into {
  readonly account: number | null
  readonly held: readonly HoldingDoc[]
}

const same = (left: string, right: string): boolean =>
  left.trim().toLowerCase() === right.trim().toLowerCase()

/** The ledger would change a holding that is there already, and these are only to be added. */
const isHeld = ({ account, held }: Into, { symbol, name }: NewHolding): boolean =>
  held.some(
    (holding) =>
      holding.accountId === account &&
      holding.closedAt === null &&
      (symbol === ''
        ? holding.symbol === null && same(holding.name, name)
        : same(holding.symbol ?? '', symbol)),
  )

const split = (list: ReadHistory, into: Into) => {
  const adding = list.newHoldings.filter((one) => one.adding)
  const known = new Set(adding.filter((one) => isHeld(into, one)))
  return { known, sent: adding.filter((one) => !known.has(one)) }
}

const ask = (
  cms: CmsReader,
  account: number | null,
  sent: readonly NewHolding[],
  planKey?: string,
): Promise<Response> =>
  cms.fetch('/api/holdings/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId: account, rows: sent.map(newHoldingRow), planKey }),
  })

/** Asks the ledger whether the holdings could be added, which saves nothing. */
export async function checkAdditions(
  cms: CmsReader,
  list: ReadHistory,
  into: Into,
): Promise<{ readonly additions: Additions; readonly failure: FormFailure | null }> {
  const { account } = into
  const { known, sent } = split(list, into)
  const problems = new Map<number, string>([...known].map(({ place }) => [place, IN_ACCOUNT]))
  if (sent.length === 0) {
    return { additions: { account, planKey: '', problems }, failure: null }
  }
  const response = await ask(cms, account, sent)
  if (!response.ok) {
    return {
      additions: { account, planKey: '', problems },
      failure: await readFailure(response, NOT_CHECKED),
    }
  }
  const { lines, planKey } = (await response.json()) as ImportAnswer
  for (const line of lines) {
    const place = sent[line.row - 1]?.place
    if (place !== undefined && line.action !== 'create') {
      problems.set(
        place,
        line.action === 'problem'
          ? line.problem === 'value'
            ? NEEDS_SYMBOL
            : PROBLEM_TEXT[line.problem]
          : IN_ACCOUNT,
      )
    }
  }
  return { additions: { account, planKey, problems }, failure: null }
}

export type Added =
  /** The ledger or the list changed after the check, so nothing was added. */
  | { readonly state: 'changed' }
  | { readonly state: 'refused'; readonly failure: FormFailure }
  | {
      readonly state: 'added'
      /** The id of each holding that was added, by the one it went by in the list. */
      readonly ids: ReadonlyMap<number, number>
      /** Why the others were not, where the ledger said it. */
      readonly reasons: ReadonlyMap<number, string>
    }

/** Adds the holdings as the member saw them. One that was sold completely is closed at once. */
export async function addHoldings(
  cms: CmsReader,
  list: ReadHistory,
  into: Into & { readonly planKey: string },
): Promise<Added> {
  const { sent } = split(list, into)
  const ids = new Map<number, number>()
  const reasons = new Map<number, string>()
  if (sent.length === 0) {
    return { state: 'added', ids, reasons }
  }
  const response = await ask(cms, into.account, sent, into.planKey)
  if (!response.ok) {
    return response.status === CONFLICT
      ? { state: 'changed' }
      : { state: 'refused', failure: await readFailure(response, NOT_CHECKED) }
  }
  const { outcomes } = (await response.json()) as ImportAnswer
  for (const outcome of outcomes ?? []) {
    const one = sent[outcome.row - 1]
    if (one === undefined) {
      continue
    }
    if ('failure' in outcome) {
      reasons.set(draftIdOf(one.place), outcome.failure)
      continue
    }
    ids.set(draftIdOf(one.place), outcome.holdingId)
    if (one.closedOn !== null) {
      const closed = await writeDoc(cms, `/api/holdings/${outcome.holdingId}`, 'PATCH', {
        closedAt: `${one.closedOn}T00:00:00.000Z`,
      })
      if (!closed.ok) {
        log('warn', 'a holding added as sold stayed open', { holding: outcome.holdingId })
      }
    }
  }
  return { state: 'added', ids, reasons }
}
