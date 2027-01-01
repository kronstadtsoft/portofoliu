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

/** The same day some months on, or the last day of a month that is too short for it. */
const monthsAfter = (day: string, months: number): string => {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last)))
    .toISOString()
    .slice(0, 10)
}

/** The first day after `today` on which an entry of `day` comes back. Days are YYYY-MM-DD. */
export const nextRepeat = (day: string, repeat: EventRepeat, today: string): string => {
  const step = MONTHS[repeat]
  const gone = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7))
  const from = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7))
  let months = Math.max(1, Math.floor((gone - from) / step)) * step
  while (monthsAfter(day, months) <= today) {
    months += step
  }
  return monthsAfter(day, months)
}
