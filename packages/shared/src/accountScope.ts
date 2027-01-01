/** The holdings of one account, or the ones held directly. */
export type AccountScope = number | 'direct'

export const inScope = (
  { accountId }: { readonly accountId: number | null },
  scope: AccountScope | null,
): boolean => scope === null || accountId === (scope === 'direct' ? null : scope)
