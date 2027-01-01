/** How often an entry of the calendar comes back. */
export const EVENT_REPEATS = ['monthly', 'quarterly', 'half-yearly', 'yearly'] as const

export type EventRepeat = (typeof EVENT_REPEATS)[number]

export const EVENT_REPEAT_LABELS: Record<EventRepeat, string> = {
  monthly: 'Every month',
  quarterly: 'Every 3 months',
  'half-yearly': 'Every 6 months',
  yearly: 'Every year',
}

const MONTHS: Record<EventRepeat, number> = {
  monthly: 1,
  quarterly: 3,
  'half-yearly': 6,
  yearly: 12,
}

export const eventRepeatOf = (value: unknown): EventRepeat | null =>
  EVENT_REPEATS.find((repeat) => repeat === value) ?? null

const endOfMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate()

/**
 * The same day some months on. The last day of a month leads to the last day of the other, so that
 * a series that began on the 31st does not stay on the 28th after February.
 */
const monthsAfter = (day: string, months: number): string => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  const last = endOfMonth(year, month + months)
  const landed = date === endOfMonth(year, month) ? last : Math.min(date, last)
  return new Date(Date.UTC(year, month - 1 + months, landed)).toISOString().slice(0, 10)
}

const monthCount = (day: string): number => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7))

/** The first day after `today` on which an entry of `day` comes back. Days are YYYY-MM-DD. */
export const nextRepeat = (day: string, repeat: EventRepeat, today: string): string => {
  const step = MONTHS[repeat]
  const months = Math.max(step, Math.ceil((monthCount(today) - monthCount(day)) / step) * step)
  const next = monthsAfter(day, months)
  // In the month of today itself, its day can be over.
  return next > today ? next : monthsAfter(day, months + step)
}
