const MS_PER_MINUTE = 60_000

const MS_PER_HOUR = 3_600_000

const MS_PER_DAY = 86_400_000

const DAY_LENGTH = 10

const ageInMinutes = (at: string, now: Date): number | undefined => {
  const parsed = new Date(at)

  return Number.isNaN(parsed.getTime())
    ? undefined
    : (now.getTime() - parsed.getTime()) / MS_PER_MINUTE
}

const ageInHours = (at: string, now: Date): number | undefined => {
  const minutes = ageInMinutes(at, now)

  return minutes === undefined ? undefined : minutes / (MS_PER_HOUR / MS_PER_MINUTE)
}

const ageInDays = (at: string, now: Date): number | undefined => {
  const minutes = ageInMinutes(at, now)

  return minutes === undefined ? undefined : minutes / (MS_PER_DAY / MS_PER_MINUTE)
}

const oldestOf = (instants: readonly (string | null)[]): string | null => {
  let oldest: string | null = null
  let oldestMs = Number.POSITIVE_INFINITY

  for (const instant of instants) {
    if (instant !== null) {
      const ms = Date.parse(instant)

      if (!Number.isNaN(ms) && ms < oldestMs) {
        oldest = instant
        oldestMs = ms
      }
    }
  }

  return oldest
}

const ZONE_PARTS_FORMATTERS = new Map<string, Intl.DateTimeFormat>()

const zonePartsFormatter = (timeZone: string): Intl.DateTimeFormat => {
  const memoized = ZONE_PARTS_FORMATTERS.get(timeZone)

  if (memoized !== undefined) {
    return memoized
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  ZONE_PARTS_FORMATTERS.set(timeZone, formatter)

  return formatter
}

const partValue = (
  parts: readonly Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number => {
  const part = parts.find((candidate) => candidate.type === type)

  return part === undefined ? 0 : Number(part.value)
}

const zoneOffsetMinutes = (instantMs: number, timeZone: string): number => {
  const parts = zonePartsFormatter(timeZone).formatToParts(new Date(instantMs))
  const asUtc = Date.UTC(
    partValue(parts, 'year'),
    partValue(parts, 'month') - 1,
    partValue(parts, 'day'),
    partValue(parts, 'hour'),
    partValue(parts, 'minute'),
    partValue(parts, 'second'),
  )

  return (asUtc - instantMs) / MS_PER_MINUTE
}

const wallClockToUtc = (wallClockAsUtcMs: number, timeZone: string): Date => {
  const firstGuess =
    wallClockAsUtcMs - zoneOffsetMinutes(wallClockAsUtcMs, timeZone) * MS_PER_MINUTE

  return new Date(wallClockAsUtcMs - zoneOffsetMinutes(firstGuess, timeZone) * MS_PER_MINUTE)
}

const pad = (value: number, width: number): string => String(value).padStart(width, '0')

/** The calendar day an instant falls on in UTC, as `YYYY-MM-DD`. */
const utcDay = (at: Date | number): string => new Date(at).toISOString().slice(0, DAY_LENGTH)

/** The day this many days after another, both as `YYYY-MM-DD`. */
const addDays = (day: string, count: number): string => utcDay(Date.parse(day) + count * MS_PER_DAY)

/** The calendar day `at` falls on in `timeZone`, as `YYYY-MM-DD`. */
const dayIn = (at: Date, timeZone: string): string => {
  const parts = zonePartsFormatter(timeZone).formatToParts(at)

  return `${pad(partValue(parts, 'year'), 4)}-${pad(partValue(parts, 'month'), 2)}-${pad(partValue(parts, 'day'), 2)}`
}

/** The zones a member can pick from, with UTC first. */
const timeZoneNames = (): readonly string[] => [
  'UTC',
  ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== 'UTC'),
]

let knownZones: ReadonlySet<string> | null = null

/**
 * The runtime's own name for a zone, or null when the value names no zone on the list. Other
 * spellings and aliases resolve to the listed name (asia/kolkata to Asia/Calcutta in V8);
 * offsets such as +02:00 and Etc/GMT-2 resolve to names that are not on the list.
 */
const canonicalTimeZone = (value: string): string | null => {
  knownZones ??= new Set(timeZoneNames())
  let resolved: string
  try {
    resolved = new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone
  } catch {
    return null
  }

  return knownZones.has(resolved) ? resolved : null
}

/** A zone name as it is stored: on the list and in the runtime's own spelling. */
const isTimeZone = (value: string): boolean => canonicalTimeZone(value) === value

/** The same day a year earlier, to compare days with. It need not exist: 29 February stays. */
const yearBefore = (day: string): string =>
  `${Number(day.slice(0, 4)) - 1}${day.slice('YYYY'.length)}`

export {
  addDays,
  ageInDays,
  ageInHours,
  ageInMinutes,
  canonicalTimeZone,
  dayIn,
  isTimeZone,
  MS_PER_DAY,
  oldestOf,
  timeZoneNames,
  utcDay,
  wallClockToUtc,
  yearBefore,
}
