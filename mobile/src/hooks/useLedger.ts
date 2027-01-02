import type { AccountScope, ReturnPeriodKey, SummaryPeriod } from '@portfolio/shared'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { useI18n } from '@/i18n'
import { type CacheScope, cacheEpoch, readCacheSync, writeCache } from '@/lib/cache'
import { useSession } from '@/lib/session'
import type {
  CalendarData,
  DashboardData,
  HistoryRange,
  HoldingsResponse,
  HoldingTransactionsData,
  ResearchListData,
  SettingsData,
} from '@/lib/types'

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function useScope(): CacheScope | null {
  const { session } = useSession()
  return useMemo(
    () => (session ? { server: session.origin, userId: session.user.id } : null),
    [session],
  )
}

export function useDashboardQuery(range: HistoryRange) {
  const { api, session } = useSession()
  const scope = useScope()

  const cached = useMemo(() => {
    if (!scope || range !== '30d') {
      return undefined
    }
    return (
      readCacheSync(
        'dashboard',
        scope,
        (v): v is DashboardData => isObject(v) && typeof v['netWorth'] === 'number',
      )?.data ?? undefined
    )
  }, [scope, range])

  return useQuery({
    queryKey: ['dashboard', session?.user.id, range],
    enabled: session !== null,
    initialData: cached,
    initialDataUpdatedAt: 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
    queryFn: async () => {
      const epoch = cacheEpoch()
      const data = await api.getDashboard(range)
      if (scope && range === '30d') {
        void writeCache('dashboard', scope, data, epoch)
      }
      return data
    },
  })
}

export function useHoldingsQuery(group: 'account' | 'category') {
  const { api, session } = useSession()
  const scope = useScope()

  const cached = useMemo(() => {
    if (!scope || group !== 'account') {
      return undefined
    }
    return (
      readCacheSync(
        'holdings',
        scope,
        (v): v is HoldingsResponse => isObject(v) && isObject(v['shaped']),
      )?.data ?? undefined
    )
  }, [scope, group])

  return useQuery({
    queryKey: ['holdings', session?.user.id, group],
    enabled: session !== null,
    initialData: cached,
    initialDataUpdatedAt: 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
    queryFn: async () => {
      const epoch = cacheEpoch()
      const data = await api.getHoldings(group)
      if (scope && group === 'account') {
        void writeCache('holdings', scope, data, epoch)
      }
      return data
    },
  })
}

/** The order the Research tab opens in, and so the one kept for a start without a connection. */
export const DEFAULT_RESEARCH_SORT = '-margin'

export function useResearchListQuery(filters: { status: string; q: string; sort: string }) {
  const { api, session } = useSession()
  const scope = useScope()
  const isDefault =
    filters.status === '' && filters.q === '' && filters.sort === DEFAULT_RESEARCH_SORT

  const cached = useMemo(() => {
    if (!scope || !isDefault) {
      return undefined
    }
    return (
      readCacheSync(
        'research',
        scope,
        (v): v is ResearchListData => isObject(v) && Array.isArray(v['entries']),
      )?.data ?? undefined
    )
  }, [scope, isDefault])

  return useQuery({
    queryKey: ['research', session?.user.id, filters.status, filters.q, filters.sort],
    enabled: session !== null,
    initialData: cached,
    initialDataUpdatedAt: 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
    queryFn: async () => {
      const epoch = cacheEpoch()
      const data = await api.getResearch(filters)
      if (scope && isDefault) {
        void writeCache('research', scope, data, epoch)
      }
      return data
    },
  })
}

export function useResearchDetailQuery(id: string) {
  const { api, session } = useSession()
  return useQuery({
    queryKey: ['research-detail', session?.user.id, id],
    enabled: session !== null && id !== '',
    queryFn: () => api.getResearchDetail(id),
  })
}

export function useMethodologyQuery() {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['methodology', session?.user.id, locale],
    enabled: session !== null,
    queryFn: () => api.getMethodology(locale),
  })
}

export function useMethodologyHistoryQuery(id: number) {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['methodology', session?.user.id, locale, id],
    enabled: session !== null && id > 0,
    queryFn: () => api.getMethodologyHistory(id, locale),
  })
}

export function useAlertsQuery() {
  const { api, session } = useSession()
  return useQuery({
    queryKey: ['alerts', session?.user.id],
    enabled: session !== null,
    queryFn: () => api.getAlerts(),
  })
}

export function useHoldingAlertsQuery(id: number) {
  const { api, session } = useSession()
  return useQuery({
    queryKey: ['holding-alerts', session?.user.id, id],
    enabled: session !== null && id > 0,
    queryFn: () => api.getHoldingAlerts(id),
  })
}

export function useHoldingTransactionsQuery(id: number, entry?: number) {
  const { api, session } = useSession()
  const queryClient = useQueryClient()
  const listKey = ['holding-transactions', session?.user.id, id, undefined]
  return useQuery({
    queryKey: ['holding-transactions', session?.user.id, id, entry],
    // The list the entry was opened from has it already, also without a connection.
    initialData: () => {
      const list = queryClient.getQueryData<HoldingTransactionsData>(listKey)
      return list?.entries.some((one) => one.id === entry) === true ? list : undefined
    },
    initialDataUpdatedAt: () => queryClient.getQueryState(listKey)?.dataUpdatedAt,
    enabled: session !== null && id > 0,
    queryFn: () => api.getHoldingTransactions(id, entry),
  })
}

/** What one account holds and returned. Without an account it asks for nothing. */
export function useAccountQuery(scope: AccountScope | null) {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['accounts', session?.user.id, scope, locale],
    enabled: session !== null && scope !== null,
    queryFn: () => api.getAccount(scope ?? 'direct', locale),
  })
}

/** The return of one account, or of all of them. */
export function useWholeReturnQuery(scope: AccountScope | null) {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['whole-return', session?.user.id, scope, locale],
    enabled: session !== null,
    queryFn: () => api.getWholeReturn(scope, locale),
  })
}

export function useSummaryQuery(period: SummaryPeriod) {
  const { api, session } = useSession()
  return useQuery({
    queryKey: ['summary', session?.user.id, period],
    enabled: session !== null,
    queryFn: () => api.getSummary(period),
  })
}

export function useReturnOverTimeQuery(asked: {
  readonly account?: string
  readonly period?: ReturnPeriodKey
  readonly index?: string
}) {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['whole-return', session?.user.id, 'over-time', locale, asked],
    enabled: session !== null,
    placeholderData: keepPreviousData,
    queryFn: () => api.getReturnOverTime({ ...asked, lang: locale }),
  })
}

export function useActivityQuery(all: boolean, enabled = true) {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['activity', session?.user.id, all, locale],
    enabled: enabled && session !== null,
    queryFn: () => api.getActivity(all, locale),
  })
}

export function useExposureQuery() {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['exposure', session?.user.id, locale],
    enabled: session !== null,
    queryFn: () => api.getExposure(locale),
  })
}

export function useHoldingExposureQuery(id: number) {
  const { api, session } = useSession()
  const { locale } = useI18n()
  return useQuery({
    queryKey: ['holding-exposure', session?.user.id, id, locale],
    enabled: session !== null && id > 0,
    queryFn: () => api.getHoldingExposure(id, locale),
  })
}

export function useCalendarQuery(month?: string, type?: string) {
  const { api, session } = useSession()
  const scope = useScope()
  const isDefault = !month && !type

  const cached = useMemo(() => {
    if (!scope || !isDefault) {
      return undefined
    }
    return (
      readCacheSync(
        'calendar',
        scope,
        (v): v is CalendarData => isObject(v) && Array.isArray(v['days']),
      )?.data ?? undefined
    )
  }, [scope, isDefault])

  return useQuery({
    queryKey: ['calendar', session?.user.id, month ?? 'now', type ?? 'all'],
    enabled: session !== null,
    initialData: cached,
    initialDataUpdatedAt: 0,
    placeholderData: keepPreviousData,
    staleTime: 0,
    queryFn: async () => {
      const epoch = cacheEpoch()
      const data = await api.getCalendar(month, type)
      if (scope && isDefault) {
        void writeCache('calendar', scope, data, epoch)
      }
      return data
    },
  })
}

export function useSettingsQuery() {
  const { api, session } = useSession()
  const scope = useScope()

  const cached = useMemo(() => {
    if (!scope) {
      return undefined
    }
    return (
      readCacheSync(
        'settings',
        scope,
        (v): v is SettingsData => isObject(v) && isObject(v['settings']),
      )?.data ?? undefined
    )
  }, [scope])

  return useQuery({
    queryKey: ['settings', session?.user.id],
    enabled: session !== null,
    initialData: cached,
    initialDataUpdatedAt: 0,
    staleTime: 0,
    queryFn: async () => {
      const epoch = cacheEpoch()
      const data = await api.getSettings()
      if (scope) {
        void writeCache('settings', scope, data, epoch)
      }
      return data
    },
  })
}

export function useInvalidateLedger() {
  const queryClient = useQueryClient()
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['holdings'] }),
      queryClient.invalidateQueries({ queryKey: ['research'] }),
      queryClient.invalidateQueries({ queryKey: ['research-detail'] }),
      queryClient.invalidateQueries({ queryKey: ['alerts'] }),
      queryClient.invalidateQueries({ queryKey: ['holding-alerts'] }),
      queryClient.invalidateQueries({ queryKey: ['methodology'] }),
      queryClient.invalidateQueries({ queryKey: ['holding-transactions'] }),
      queryClient.invalidateQueries({ queryKey: ['whole-return'] }),
      queryClient.invalidateQueries({ queryKey: ['summary'] }),
      queryClient.invalidateQueries({ queryKey: ['activity'] }),
      queryClient.invalidateQueries({ queryKey: ['exposure'] }),
      queryClient.invalidateQueries({ queryKey: ['holding-exposure'] }),
      queryClient.invalidateQueries({ queryKey: ['calendar'] }),
      queryClient.invalidateQueries({ queryKey: ['event'] }),
      queryClient.invalidateQueries({ queryKey: ['accounts'] }),
      queryClient.invalidateQueries({ queryKey: ['settings'] }),
    ])
  }, [queryClient])
}
