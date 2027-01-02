/** The holdings of one account, or the ones held directly. */
export type AccountScope = number | 'direct'

export const inScope = (
  { accountId }: { readonly accountId: number | null },
  scope: AccountScope | null,
): boolean => scope === null || accountId === (scope === 'direct' ? null : scope)

/** The account that an address names, or null when it names none. */
export function scopeOf(raw: string | null | undefined): AccountScope | null {
  if (raw === 'direct') {
    return raw
  }
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 && String(id) === raw ? id : null
}
