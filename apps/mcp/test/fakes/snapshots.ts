import { type Answer, type Call, page, type Reply } from './cms'
import { called, jsonOf, textOf, toolsAnswering } from './server'

const NOW = '2026-08-10T09:00:00.000Z'

const TODAY = '2026-08-10T00:00:00.000Z'

const YEAR_BACK = '2025-08-11T00:00:00.000Z'

const DAY_MS = 86_400_000

const DAY_KEY_LENGTH = 10

const settings = {
  baseCurrency: 'EUR',
  priceStaleAfterMinutes: 120,
  fxStaleAfterHours: 36,
  manualValueStaleAfterDays: 180,
}

const snapshot = (day: string, totalValue: number, baseCurrency = 'EUR') => ({
  id: Date.parse(day),
  date: `${day}T00:00:00.000Z`,
  baseCurrency,
  totalValue,
  valuedCount: 4,
  unvaluedCount: 0,
  updatedAt: `${day}T21:40:07.000Z`,
})

const dayBefore = (days: number): string =>
  new Date(Date.parse(TODAY) - days * DAY_MS).toISOString().slice(0, DAY_KEY_LENGTH)

const inWindow = (rows: readonly Record<string, unknown>[], call: Call) => {
  const from = call.search.get('where[date][greater_than_equal]')
  const to = call.search.get('where[date][less_than_equal]')

  return rows.filter((row) => {
    const at = Date.parse(String(row['date']))

    return (from === null || at >= Date.parse(from)) && (to === null || at <= Date.parse(to))
  })
}

const inCurrency = (rows: readonly Record<string, unknown>[], call: Call) => {
  const wanted = call.search.get('where[or][0][baseCurrency][equals]')
  const orMissing = call.search.get('where[or][1][baseCurrency][exists]') === 'false'

  return wanted === null
    ? rows
    : rows.filter(
        (row) =>
          row['baseCurrency'] === wanted ||
          (orMissing && (row['baseCurrency'] === undefined || row['baseCurrency'] === null)),
      )
}

const newestFirst = (rows: readonly Record<string, unknown>[]) =>
  [...rows].sort((left, right) => String(right['date']).localeCompare(String(left['date'])))

const series =
  (rows: readonly Record<string, unknown>[]): Answer =>
  (call: Call): Reply => {
    if (call.path === '/api/user-settings/mine') {
      return { body: settings }
    }

    if (call.path === '/api/snapshots') {
      const found = newestFirst(inCurrency(inWindow(rows, call), call))
      const limit = Number(call.search.get('limit') ?? found.length)

      return page(found.slice(0, limit), found.length)
    }

    return page([])
  }

interface Point {
  readonly date: string
  readonly value: number
  readonly currency: string
  readonly unvaluedCount: number | null
  readonly observedAt: string | null
}

interface History {
  readonly baseCurrency: string
  readonly requestedFrom: string
  readonly requestedTo: string
  readonly coveredFrom: string | null
  readonly coveredTo: string | null
  readonly rows: readonly Point[]
  readonly returned: number
  readonly total: number
  readonly truncated: boolean
  readonly note?: string
  readonly excludedForCurrencyChange: number
  readonly excludedNote?: string
}

interface Refusal {
  readonly isError: boolean
  readonly said: string
}

const historyOf = async (
  rows: readonly Record<string, unknown>[],
  args?: Record<string, unknown>,
): Promise<History> => {
  const { tools } = toolsAnswering(series(rows))

  return jsonOf(await called(tools, 'net_worth_history', args)) as History
}

const askedFor = async (args: Record<string, unknown>): Promise<Refusal> => {
  const { tools } = toolsAnswering(series([]))
  const answer = await called(tools, 'net_worth_history', args)

  return { isError: answer.isError === true, said: textOf(answer) }
}

export type { History, Point, Refusal }
export { askedFor, DAY_MS, dayBefore, historyOf, NOW, series, snapshot, TODAY, YEAR_BACK }
