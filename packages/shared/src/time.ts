const MS_PER_MINUTE = 60_000

const MS_PER_HOUR = 3_600_000

const MS_PER_DAY = 86_400_000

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

const oldestOf = (instants: readonly (string | null)[]): string | null =>
  instants.reduce<string | null>(
    (oldest, instant) =>
      instant === null || (oldest !== null && Date.parse(oldest) <= Date.parse(instant))
        ? oldest
        : instant,
    null,
  )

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

export { ageInDays, ageInHours, ageInMinutes, MS_PER_DAY, oldestOf, wallClockToUtc }
