const MS_PER_DAY = 86_400_000

const DAY_PREFIX = /^(\d{4})-(\d{2})-(\d{2})/u

const CLOSE_DATE_NOT_A_DAY = 'That day is not on the calendar. Pick the day the holding closed.'

const CLOSE_DATE_AHEAD = 'That day has not come yet. Pick the day the holding closed.'

/** The start of the UTC day a value begins with, or null when the calendar has no such day. */
const calendarDay = (value: unknown): number | null => {
  const text = value instanceof Date ? value.toISOString() : value
  if (typeof text !== 'string') {
    return null
  }
  const match = DAY_PREFIX.exec(text)
  if (match === null) {
    return null
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const at = new Date(Date.UTC(year, month - 1, day))
  const real =
    at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day
  return real ? at.getTime() : null
}

/**
 * Why a close date cannot be saved, or null. It must be a day the calendar has, and one that
 * has begun somewhere: the earliest time zone runs fourteen hours ahead of UTC, so tomorrow in
 * UTC is the latest day a member anywhere can truthfully call today.
 */
const closeDateProblem = (value: unknown, now: Date): string | null => {
  const day = calendarDay(value)
  if (day === null) {
    return CLOSE_DATE_NOT_A_DAY
  }
  const tomorrow = Math.floor(now.getTime() / MS_PER_DAY) * MS_PER_DAY + MS_PER_DAY
  return day > tomorrow ? CLOSE_DATE_AHEAD : null
}

export { CLOSE_DATE_AHEAD, CLOSE_DATE_NOT_A_DAY, calendarDay, closeDateProblem }
