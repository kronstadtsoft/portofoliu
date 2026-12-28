import {
  type CurrencyCode,
  isIncome,
  isRequestId,
  isTrade,
  type LedgerTransaction,
  type LeftOutGap,
  LIABILITY_KIND,
  plainDecimal,
  type ReturnGap,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPES,
  type TransactionType,
  type UnrecordedDividend,
  yearBefore,
} from '@portfolio/shared'
import { phrase, said, t } from '../i18n/text'
import type { HoldingDoc } from './cms-docs.server'
import { asNumber, asText } from './cms-json'
import {
  currencyOf,
  type Draft,
  dateInputValue,
  dayToIso,
  editedFromOf,
  FieldProblem,
  type FormRead,
  HELD_DIRECTLY_LABEL,
  idOf,
  numberOf,
  orNull,
  readForm,
  type Saved,
  textOf,
} from './ledger-fields'
import type { FormFailure } from './payload-errors'
import { optionsFrom, type SelectOption } from './select-options'

/** A list opens on this many entries; its link shows the rest. */
export const ENTRIES_SHOWN = 50

export const TYPE_OPTIONS = optionsFrom(TRANSACTION_TYPES, TRANSACTION_TYPE_LABELS)

export function transactionTypeOf(raw: string | null | undefined): TransactionType {
  return TRANSACTION_TYPES.find((type) => type === raw) ?? 'buy'
}

export const GAP_LINES: Record<ReturnGap, string> = {
  'no-trades': phrase(
    'Record what you bought to see the return: every purchase and sale, from the first one.',
  ),
  currencies: phrase('No return is shown because the transactions are in more than one currency.'),
  split: phrase('No return is shown until you answer the stock split on the Holdings page.'),
  quantity: phrase(
    'No return is shown because the purchases and sales recorded here do not add up to the quantity of the holding.',
  ),
  outdated: phrase(
    'No return is shown because the value of this holding was written before the last trade. Edit the holding and enter what it is worth now, or confirm the value it has.',
  ),
  value: phrase(
    'No return is shown because the holding has no current value in the currency of its transactions.',
  ),
}

/** The same reasons, short enough to stand beside the name of a holding. */
export const LEFT_OUT_LINES: Record<LeftOutGap, string> = {
  'no-trades': phrase('No purchase recorded'),
  currencies: phrase('Transactions in more than one currency'),
  split: phrase('A stock split waits for your answer on the Holdings page'),
  quantity: phrase('Purchases and sales do not add up to its quantity'),
  outdated: phrase('Its value was written before the last trade'),
  value: phrase('No current value'),
  rate: phrase('No exchange rate for today or for one of its days'),
}

/** What the paid amount means for each type, as the form words it. */
export const AMOUNT_HINTS: Record<TransactionType, string> = {
  buy: phrase('The total you paid, with fees.'),
  sell: phrase('The total you received, after fees.'),
  dividend: phrase('What reached you, after any tax withheld.'),
  interest: phrase('What reached you, after any tax withheld.'),
  fee: phrase('A fee that is not part of a purchase or a sale.'),
}

/** The form names the pair of money fields after `paid`; the CMS keeps them side by side. */
const FORM_FIELDS: Readonly<Record<string, string>> = {
  amount: 'paid.amount',
  currency: 'paid.currency',
  changesHolding: 'included',
}

export function onForm({ message, fields }: FormFailure): FormFailure {
  return {
    message,
    fields: Object.fromEntries(
      Object.entries(fields).map(([path, text]) => [FORM_FIELDS[path] ?? path, text]),
    ),
  }
}

/** The fields a new entry and a correction share. */
function entryBody(form: FormData): Record<string, unknown> {
  const type = transactionTypeOf(textOf(form, 'type'))
  const date = dayToIso(textOf(form, 'date'))
  if (date === null) {
    throw new FieldProblem('date', t('Pick the day it happened.'))
  }
  const quantity = isTrade(type) ? numberOf(form, 'quantity') : null
  if (isTrade(type) && quantity === null) {
    throw new FieldProblem('quantity', t('Enter how many units were bought or sold.'))
  }
  const amount = numberOf(form, 'paid.amount')
  if (amount === null) {
    throw new FieldProblem('paid.amount', t('Enter the amount.'))
  }
  return {
    type,
    date,
    quantity,
    amount,
    currency: currencyOf(form, 'paid.currency'),
    notes: orNull(textOf(form, 'notes')),
  }
}

export function correctionIn(form: FormData): FormRead<Record<string, unknown>> {
  return readForm(() => entryBody(form))
}

export function newEntryIn(form: FormData): FormRead<Record<string, unknown>> {
  return readForm(() => {
    const holding = idOf(form, 'holding')
    const requestId = textOf(form, 'requestId')
    if (holding === null) {
      throw new FieldProblem('holding', t('Pick the holding it belongs to.'))
    }
    return {
      ...entryBody(form),
      holding,
      changesHolding: form.get('included') !== 'true',
      ...(isRequestId(requestId) ? { requestId } : {}),
    }
  })
}

/** What a dividend opens the form with. The member replaces the amount, which is before tax. */
export function dividendDraft({ amount, currency }: UnrecordedDividend): Draft {
  return {
    type: 'dividend',
    'paid.amount': amount === null ? '' : plainDecimal(amount),
    'paid.currency': currency,
  }
}

export function transactionDraft(doc: Record<string, unknown>): Draft {
  const quantity = asNumber(doc['quantity'])
  return {
    type: transactionTypeOf(asText(doc['type'])),
    date: dateInputValue(asText(doc['date'])),
    quantity: quantity === null ? '' : plainDecimal(quantity),
    'paid.amount': plainDecimal(asNumber(doc['amount']) ?? 0),
    'paid.currency': asText(doc['currency']) ?? '',
    notes: asText(doc['notes']) ?? '',
    ...editedFromOf(doc),
  }
}

export interface HoldingChoice extends SelectOption {
  readonly currency: CurrencyCode | null
  readonly byHand: boolean
  readonly name: string
  readonly closed: boolean
}

/** The currency a new entry of a holding starts in. */
export const entryCurrencyOf = (
  { costBasis, manualValue }: Pick<HoldingDoc, 'costBasis' | 'manualValue'>,
  quoted: CurrencyCode | null,
): CurrencyCode | null => costBasis?.currency ?? manualValue?.currency ?? quoted

/** Every holding a transaction can belong to: open ones first, and no debts. */
export function holdingChoices(
  holdings: readonly HoldingDoc[],
  names: ReadonlyMap<number, string>,
  priceCurrency: (holding: HoldingDoc) => CurrencyCode | null,
): readonly HoldingChoice[] {
  return holdings
    .filter((holding) => holding.kind !== LIABILITY_KIND)
    .sort((left, right) => Number(left.closedAt !== null) - Number(right.closedAt !== null))
    .map((holding) => {
      const name = names.get(holding.id) ?? holding.name
      return {
        value: String(holding.id),
        label: holding.closedAt === null ? name : t('{name} (closed)', { name }),
        own: true,
        name,
        closed: holding.closedAt !== null,
        currency: entryCurrencyOf(holding, priceCurrency(holding)),
        byHand: holding.valuation === 'manual',
      }
    })
}

export interface IncomeRow {
  readonly key: string
  readonly label: string
  readonly amount: number
}

/** The name of each holding, with its account where two holdings share the name. */
export function distinctNames(
  holdings: readonly Pick<HoldingDoc, 'id' | 'name' | 'accountId'>[],
  accounts: readonly { readonly id: number; readonly name: string }[],
): ReadonlyMap<number, string> {
  const times = new Map<string, number>()
  for (const { name } of holdings) {
    times.set(name, (times.get(name) ?? 0) + 1)
  }
  const accountNames = new Map(accounts.map(({ id, name }) => [id, name]))
  return new Map(
    holdings.map(({ id, name, accountId }) => {
      const account = accountId === null ? said(HELD_DIRECTLY_LABEL) : accountNames.get(accountId)
      return [id, times.get(name) === 1 || account === undefined ? name : `${name} (${account})`]
    }),
  )
}

/** The holdings under those names. */
export function withDistinctNames<T extends Pick<HoldingDoc, 'id' | 'name' | 'accountId'>>(
  holdings: readonly T[],
  accounts: readonly { readonly id: number; readonly name: string }[],
): readonly T[] {
  const names = distinctNames(holdings, accounts)
  return holdings.map((row) => ({ ...row, name: names.get(row.id) ?? row.name }))
}

export interface IncomeView {
  /** Received in the twelve months up to today, in the base currency at today's rates. */
  readonly lastYear: number
  readonly byYear: readonly IncomeRow[]
  readonly byHolding: readonly IncomeRow[]
  /** Entries left out because no rate for their currency is stored. */
  readonly unconverted: number
}

const sumBy = <Key>(
  entries: readonly { readonly key: Key; readonly amount: number }[],
): ReadonlyMap<Key, number> => {
  const sums = new Map<Key, number>()
  for (const { key, amount } of entries) {
    sums.set(key, (sums.get(key) ?? 0) + amount)
  }
  return sums
}

export function incomeOf(
  transactions: readonly LedgerTransaction[],
  names: ReadonlyMap<number, string>,
  factorOf: (currency: CurrencyCode) => number | null,
  today: string,
): IncomeView | null {
  // An entry can be dated tomorrow, for a member whose day has already begun.
  const received = transactions.filter(({ type, day }) => isIncome(type) && day <= today)
  if (received.length === 0) {
    return null
  }
  const converted = received.flatMap((entry) => {
    const factor = factorOf(entry.currency)
    return factor === null ? [] : [{ ...entry, amount: entry.amount * factor }]
  })
  const after = yearBefore(today)
  const recent = converted.filter(({ day }) => day > after)
  const byYear = sumBy(converted.map(({ day, amount }) => ({ key: day.slice(0, 4), amount })))
  const byHolding = sumBy(recent.map(({ holdingId, amount }) => ({ key: holdingId, amount })))
  return {
    lastYear: recent.reduce((sum, { amount }) => sum + amount, 0),
    byYear: [...byYear]
      .sort(([left], [right]) => right.localeCompare(left))
      .map(([year, amount]) => ({ key: year, label: year, amount })),
    byHolding: [...byHolding]
      .sort(([, left], [, right]) => right - left)
      .map(([id, amount]) => ({
        key: String(id),
        label: names.get(id) ?? t('Holding {id}', { id }),
        amount,
      })),
    unconverted: received.length - converted.length,
  }
}

/** What the page says after a save, given the entry that was saved and its holding. */
export function savedLine(
  saved: Saved | null,
  entry: LedgerTransaction | undefined,
  closed: boolean,
): string | null {
  if (saved?.kind === 'deleted') {
    return t('Deleted the transaction. The holding itself was not changed.')
  }
  if (saved?.kind === 'updated') {
    return t('Saved the transaction. The holding itself was not changed.')
  }
  if (saved?.kind !== 'added' || entry === undefined) {
    return null
  }
  if (!(entry.changesHolding && isTrade(entry.type))) {
    return t('Recorded the transaction.')
  }
  if (closed) {
    return t('Recorded the sale. Nothing is left, so the holding is closed.')
  }
  return entry.type === 'buy'
    ? t('Recorded the purchase and added it to the holding.')
    : t('Recorded the sale and took it off the holding.')
}
