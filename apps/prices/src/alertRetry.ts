import {
  asArray,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  describeError,
  parseJson,
  toCurrencyCode,
} from '@portfolio/shared'
import type { AlertEventInput } from './cmsAlerts'

// One object per member, so a member's own run reads and writes only their crossings and never
// writes back another member's from a copy that a concurrent run has since changed.
const RETRY_PREFIX = 'state/alert-retries/'

const retryKey = (owner: number): string => `${RETRY_PREFIX}${String(owner)}.json`

interface Firing extends AlertEventInput {
  readonly link: string
}

const toFiring = (value: unknown): readonly Firing[] => {
  const record = asRecord(value)
  const owner = asFiniteNumber(record?.['owner'])
  const alert = asFiniteNumber(record?.['alert'])
  const firedAt = asNonEmptyString(record?.['firedAt'])
  const message = asNonEmptyString(record?.['message'])
  const price = asFiniteNumber(record?.['price'])
  const currency = toCurrencyCode(asNonEmptyString(record?.['currency']))
  const link = asNonEmptyString(record?.['link'])

  return owner === undefined ||
    alert === undefined ||
    firedAt === undefined ||
    message === undefined ||
    price === undefined ||
    currency === undefined ||
    link === undefined
    ? []
    : [{ owner, alert, firedAt, message, price, currency, link }]
}

const listRetryKeys = async (bucket: R2Bucket): Promise<readonly string[]> => {
  const keys: string[] = []
  let cursor: string | undefined

  do {
    const page = await bucket.list({
      prefix: RETRY_PREFIX,
      ...(cursor === undefined ? {} : { cursor }),
    })

    keys.push(...page.objects.map((object) => object.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)

  return keys
}

const readRetryObject = async (bucket: R2Bucket, key: string): Promise<readonly Firing[]> => {
  const object = await bucket.get(key)

  return object === null
    ? []
    : (asArray(parseJson(await object.text())) ?? [])
        .flatMap(toFiring)
        .filter((firing) => retryKey(firing.owner) === key)
}

/** The crossings owed to one member, or to every member when `owner` is null, by member. */
const settleRetries = async (
  bucket: R2Bucket,
  owner: number | null,
  errors: string[],
): Promise<ReadonlyMap<number, readonly Firing[]>> => {
  try {
    const keys = owner === null ? await listRetryKeys(bucket) : [retryKey(owner)]
    const firings = await Promise.all(keys.map((key) => readRetryObject(bucket, key)))

    return retriesByOwner(firings.flat())
  } catch (error) {
    errors.push(`alert retry read: ${describeError(error)}`)

    return new Map()
  }
}

/**
 * Stores what each member of the run is still owed and drops the object of a member it read
 * who is owed nothing now, a member who has left included.
 */
const keepRetries = async (
  bucket: R2Bucket,
  before: ReadonlyMap<number, readonly Firing[]>,
  after: readonly Firing[],
  errors: string[],
): Promise<void> => {
  const owed = retriesByOwner(after)
  const settled = [...before.keys()].filter((owner) => !owed.has(owner))
  const results = await Promise.allSettled([
    ...[...owed].map(([owner, firings]) =>
      bucket.put(retryKey(owner), JSON.stringify(firings), {
        httpMetadata: { contentType: 'application/json' },
      }),
    ),
    ...(settled.length === 0 ? [] : [bucket.delete(settled.map(retryKey))]),
  ])

  for (const result of results) {
    if (result.status === 'rejected') {
      errors.push(
        `alert retry write, ${after.length} crossing(s) may not be kept for the next run: ${describeError(result.reason)}`,
      )
    }
  }
}

const retriesByOwner = (firings: readonly Firing[]): ReadonlyMap<number, readonly Firing[]> => {
  const grouped = new Map<number, Firing[]>()

  for (const firing of firings) {
    grouped.set(firing.owner, [...(grouped.get(firing.owner) ?? []), firing])
  }

  return grouped
}

export type { Firing as PendingFiring }
export { keepRetries, retryKey, settleRetries }
