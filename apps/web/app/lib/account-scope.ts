import { LIABILITY_KIND } from '@portfolio/shared'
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

export const accountReturnPath = (scope: AccountScope): string => `/return?account=${scope}`

export interface ScopeChoice {
  readonly scope: AccountScope
  readonly name: string
}

/** The accounts that can have a return of their own, closed holdings included. */
export function scopesWithReturn(
  holdings: readonly Pick<HoldingDoc, 'accountId' | 'kind'>[],
  accounts: readonly AccountDoc[],
): readonly ScopeChoice[] {
  const used = new Set(
    holdings.filter(({ kind }) => kind !== LIABILITY_KIND).map(({ accountId }) => accountId),
  )
  return [
    ...accounts.filter(({ id }) => used.has(id)).map(({ id, name }) => ({ scope: id, name })),
    ...(used.has(null) ? [{ scope: 'direct' as const, name: said(HELD_DIRECTLY_LABEL) }] : []),
  ]
}
