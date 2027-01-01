import {
  calendarDay,
  matchesSearch,
  TRANSACTION_TYPES,
  type TransactionType,
} from '@portfolio/shared'

/** What the list of transactions is narrowed to. An empty text leaves that part out. */
export interface ActivityFilter {
  /** Words from the name or the symbol of a holding. */
  readonly query: string
  readonly type: TransactionType | ''
  readonly from: string
  readonly to: string
}

export const NO_FILTER: ActivityFilter = { query: '', type: '', from: '', to: '' }

export const isFiltered = (filter: ActivityFilter): boolean =>
  Object.values(filter).some((part) => part !== '')

const dayIn = (params: URLSearchParams, name: string): string => {
  const day = params.get(name) ?? ''
  return calendarDay(day) === null ? '' : day
}

export const activityFilterOf = (params: URLSearchParams): ActivityFilter => ({
  query: (params.get('q') ?? '').trim(),
  type: TRANSACTION_TYPES.find((type) => type === params.get('type')) ?? '',
  from: dayIn(params, 'from'),
  to: dayIn(params, 'to'),
})

/** The filter in the words of the CMS, or null when no holding goes by that name. */
export function activityWhere(
  { query, type, from, to }: ActivityFilter,
  holdings: readonly {
    readonly id: number
    readonly name: string
    readonly symbol: string | null
  }[],
): Record<string, string> | null {
  const named =
    query === ''
      ? null
      : holdings.filter(({ name, symbol }) => matchesSearch(query, `${name} ${symbol ?? ''}`))
  if (named?.length === 0) {
    return null
  }
  return {
    ...(named === null ? {} : { 'where[holding][in]': named.map(({ id }) => id).join(',') }),
    ...(type === '' ? {} : { 'where[type][equals]': type }),
    ...(from === '' ? {} : { 'where[date][greater_than_equal]': `${from}T00:00:00.000Z` }),
    ...(to === '' ? {} : { 'where[date][less_than_equal]': `${to}T23:59:59.999Z` }),
  }
}
