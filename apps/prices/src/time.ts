const startOfUtcDay = (at: Date): Date => {
  const copy = new Date(at.getTime())

  copy.setUTCHours(0, 0, 0, 0)

  return copy
}

const ISO_DATE_LENGTH = 10

const isoDateOf = (iso: string): string => iso.slice(0, ISO_DATE_LENGTH)

const startOfUtcDayIso = (at: Date): string => startOfUtcDay(at).toISOString()

export { isoDateOf, startOfUtcDayIso }
