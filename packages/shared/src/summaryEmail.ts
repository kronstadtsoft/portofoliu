import type { SummaryPeriod } from './periodSummary'
import { dayIn, wallClockToUtc } from './time'

export const SUMMARY_EMAILS = ['weekly', 'monthly'] as const

export type SummaryEmail = (typeof SUMMARY_EMAILS)[number]

export const isSummaryEmail = (value: unknown): value is SummaryEmail =>
  SUMMARY_EMAILS.includes(value as SummaryEmail)

/** The days each email sums up. */
export const SUMMARY_EMAIL_PERIODS = {
  weekly: '7d',
  monthly: 'last-month',
} as const satisfies Record<SummaryEmail, SummaryPeriod>

const SEND_FROM_MS = 8 * 3_600_000

const MONDAY = 1

/**
 * The day of the summary that may go out now, in the member's own zone, or null. It goes from eight
 * in the morning, on a Monday or on the first of the month. A day that is over is not made up for.
 */
export const summaryEmailDay = (
  every: SummaryEmail,
  now: Date,
  timeZone: string,
): string | null => {
  const day = dayIn(now, timeZone)
  const isItsDay = every === 'weekly' ? new Date(day).getUTCDay() === MONDAY : day.endsWith('-01')
  return isItsDay && now >= wallClockToUtc(Date.parse(day) + SEND_FROM_MS, timeZone) ? day : null
}
