import { type LedgerTransaction, LIABILITY_KIND } from '@portfolio/shared'
import { said } from '../i18n/text'
import type { AccountDoc, HoldingDoc } from './cms-docs.server'
import { HELD_DIRECTLY_LABEL } from './ledger-fields'

/** The holdings of one account, or the ones held directly. */
export type AccountScope = number | 'direct'

export function scopeOf(raw: string | null | undefined): AccountScope | null {
  if (raw === 'direct') {
    return raw
  }
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 && String(id) === raw ? id : null
}

export const inScope = (
  { accountId }: Pick<HoldingDoc, 'accountId'>,
  scope: AccountScope | null,
): boolean => scope === null || accountId === (scope === 'direct' ? null : scope)

export const accountPath = (scope: AccountScope): string => `/accounts/${scope}`

/** The return page for an account, or for all of them, with the period and index it compares. */
export function returnPath({
  account,
  period = null,
  index = null,
}: {
  readonly account: AccountScope | null
  readonly period?: string | null
  readonly index?: string | null
}): string {
  const given = Object.entries({ account, period, index }).flatMap(([key, value]) =>
    value === null ? [] : [[key, String(value)]],
  )
  const query = new URLSearchParams(given).toString()
  return query === '' ? '/return' : `/return?${query}`
}

export interface ScopeChoice {
  readonly scope: AccountScope
  readonly name: string
}

/**
 * The accounts that can have a return of their own, closed holdings included. Debts have none, and
 * cash only once its purchase is recorded.
 */
export function scopesWithReturn(
  holdings: readonly Pick<HoldingDoc, 'id' | 'accountId' | 'kind'>[],
  accounts: readonly AccountDoc[],
  entries: readonly Pick<LedgerTransaction, 'holdingId' | 'type'>[],
): readonly ScopeChoice[] {
  const bought = new Set(
    entries.filter(({ type }) => type === 'buy').map(({ holdingId }) => holdingId),
  )
  const used = new Set(
    holdings
      .filter(({ id, kind }) => kind !== LIABILITY_KIND && (kind !== 'cash' || bought.has(id)))
      .map(({ accountId }) => accountId),
  )
  return [
    ...accounts.filter(({ id }) => used.has(id)).map(({ id, name }) => ({ scope: id, name })),
    ...(used.has(null) ? [{ scope: 'direct' as const, name: said(HELD_DIRECTLY_LABEL) }] : []),
  ]
}
