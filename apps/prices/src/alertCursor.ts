import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  type CurrencyCode,
  describeError,
  parseJson,
  toCurrencyCode,
} from '@portfolio/shared'

// One object per member, mirroring state/alert-retries/<owner>.json so a member refresh only
// reads and updates that member's observation cursor without touching other members' baselines.
const CURSOR_PREFIX = 'state/alert-cursors/'

const CURSOR_KEY_PATTERN = /^state\/alert-cursors\/(\d+)\.json$/

const cursorKey = (owner: number): string => `${CURSOR_PREFIX}${String(owner)}.json`

interface AlertCursor {
  readonly price: number
  readonly currency: CurrencyCode
  readonly fetchedAt: string
}

type TenantCursors = ReadonlyMap<string, AlertCursor>

type CursorBook = ReadonlyMap<number, TenantCursors>

const ownerFromKey = (key: string): number | null => {
  const match = CURSOR_KEY_PATTERN.exec(key)

  if (match === null) {
    return null
  }

  const owner = Number(match[1])

  return Number.isSafeInteger(owner) && owner > 0 ? owner : null
}

const parseTenantCursors = (raw: unknown): TenantCursors => {
  const record = asRecord(raw)

  if (record === undefined) {
    return new Map()
  }

  const cursors = new Map<string, AlertCursor>()

  for (const [symbol, value] of Object.entries(record)) {
    const entry = asRecord(value)
    const price = asFiniteNumber(entry?.['price'])
    const currency = toCurrencyCode(asNonEmptyString(entry?.['currency']))
    const fetchedAt = asNonEmptyString(entry?.['fetchedAt'])

    if (
      price !== undefined &&
      price > 0 &&
      currency !== undefined &&
      fetchedAt !== undefined &&
      !Number.isNaN(Date.parse(fetchedAt))
    ) {
      cursors.set(symbol, { price, currency, fetchedAt })
    }
  }

  return cursors
}

const listCursorKeys = async (bucket: R2Bucket): Promise<readonly string[]> => {
  const keys: string[] = []
  let cursor: string | undefined

  do {
    const page = await bucket.list({
      prefix: CURSOR_PREFIX,
      ...(cursor === undefined ? {} : { cursor }),
    })

    keys.push(...page.objects.map((object) => object.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)

  return keys
}

const readCursorEntry = async (
  bucket: R2Bucket,
  key: string,
): Promise<readonly [number, TenantCursors] | null> => {
  const owner = ownerFromKey(key)

  if (owner === null) {
    return null
  }

  const object = await bucket.get(key)

  if (object === null) {
    return null
  }

  return [owner, parseTenantCursors(parseJson(await object.text()))] as const
}

const settleCursors = async (
  bucket: R2Bucket,
  owner: number | null,
  errors: string[],
): Promise<CursorBook> => {
  try {
    const keys = owner === null ? await listCursorKeys(bucket) : [cursorKey(owner)]
    const entries = await Promise.all(keys.map((key) => readCursorEntry(bucket, key)))
    const book = new Map<number, TenantCursors>()

    for (const entry of entries) {
      if (entry !== null) {
        book.set(entry[0], entry[1])
      }
    }

    return book
  } catch (error) {
    errors.push(`alert cursor read: ${describeError(error)}`)

    return new Map()
  }
}

const cursorsEqual = (left: TenantCursors | undefined, right: TenantCursors): boolean => {
  if (left === undefined || left.size !== right.size) {
    return false
  }

  for (const [symbol, entry] of left) {
    const other = right.get(symbol)

    if (
      other === undefined ||
      other.price !== entry.price ||
      other.currency !== entry.currency ||
      other.fetchedAt !== entry.fetchedAt
    ) {
      return false
    }
  }

  return true
}

const keepCursors = async (
  bucket: R2Bucket,
  before: CursorBook,
  afterByOwner: CursorBook,
  errors: string[],
): Promise<void> => {
  const updates: Array<readonly [number, TenantCursors]> = []

  for (const [owner, after] of afterByOwner) {
    if (after.size > 0 && !cursorsEqual(before.get(owner), after)) {
      updates.push([owner, after])
    }
  }

  const removed = [...before.keys()].filter((owner) => (afterByOwner.get(owner)?.size ?? 0) === 0)

  if (updates.length === 0 && removed.length === 0) {
    return
  }

  const results = await Promise.allSettled([
    ...updates.map(([owner, cursors]) =>
      bucket.put(cursorKey(owner), JSON.stringify(Object.fromEntries(cursors)), {
        httpMetadata: { contentType: 'application/json' },
      }),
    ),
    ...(removed.length === 0 ? [] : [bucket.delete(removed.map(cursorKey))]),
  ])

  for (const result of results) {
    if (result.status === 'rejected') {
      errors.push(`alert cursor write: ${describeError(result.reason)}`)
    }
  }
}

export type { AlertCursor, CursorBook, TenantCursors }
export { CURSOR_PREFIX, cursorKey, keepCursors, settleCursors }
