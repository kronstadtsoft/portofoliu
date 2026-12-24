const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const asArray = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : [])

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

const asText = (value: unknown): string | null => {
  const text = typeof value === 'string' ? value.trim() : ''

  return text === '' ? null : text
}

const asFlag = (value: unknown): boolean => value === true

const asRelationId = (value: unknown): number | null =>
  asNumber(value) ?? asNumber(asRecord(value)?.['id'])

const asIsoDate = (value: unknown): string | null => {
  const text = asText(value)

  if (text === null) {
    return null
  }

  const parsed = new Date(text)

  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

const rowsOf = (value: unknown): readonly Record<string, unknown>[] =>
  asArray(value).flatMap((entry) => {
    const record = asRecord(entry)

    return record === null ? [] : [record]
  })

const docsOf = (payload: unknown): readonly Record<string, unknown>[] =>
  rowsOf(asRecord(payload)?.['docs'])

/** A stored whole day is midnight UTC. */
const dayOf = (value: unknown): string | null => asIsoDate(value)?.slice(0, 10) ?? null

const startOfDay = (day: string): string => `${day}T00:00:00.000Z`

const totalOf = (payload: unknown, fallback: number): number =>
  asNumber(asRecord(payload)?.['totalDocs']) ?? fallback

const writtenDoc = (payload: unknown): Record<string, unknown> | null => {
  const body = asRecord(payload)

  return asRecord(body?.['doc']) ?? body
}

const query = (params: Record<string, string>): string => new URLSearchParams(params).toString()

const parseJson = (body: string): unknown => {
  try {
    return JSON.parse(body) as unknown
  } catch {
    return undefined
  }
}

export {
  asArray,
  asFlag,
  asIsoDate,
  asNumber,
  asRecord,
  asRelationId,
  asText,
  dayOf,
  docsOf,
  parseJson,
  query,
  rowsOf,
  startOfDay,
  totalOf,
  writtenDoc,
}
