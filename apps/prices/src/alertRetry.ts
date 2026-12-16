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

const RETRY_KEY = 'state/alert-retries.json'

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

const readRetries = async (bucket: R2Bucket): Promise<readonly Firing[]> => {
  const object = await bucket.get(RETRY_KEY)

  return object === null ? [] : (asArray(parseJson(await object.text())) ?? []).flatMap(toFiring)
}

const writeRetries = async (
  bucket: R2Bucket,
  before: readonly Firing[],
  after: readonly Firing[],
): Promise<void> => {
  if (after.length > 0) {
    await bucket.put(RETRY_KEY, JSON.stringify(after), {
      httpMetadata: { contentType: 'application/json' },
    })
  } else if (before.length > 0) {
    await bucket.delete(RETRY_KEY)
  }
}

const settleRetries = async (bucket: R2Bucket, errors: string[]): Promise<readonly Firing[]> => {
  try {
    return await readRetries(bucket)
  } catch (error) {
    errors.push(`alert retry read: ${describeError(error)}`)

    return []
  }
}

const keepRetries = async (
  bucket: R2Bucket,
  before: readonly Firing[],
  after: readonly Firing[],
  errors: string[],
): Promise<void> => {
  try {
    await writeRetries(bucket, before, after)
  } catch (error) {
    errors.push(
      `alert retry write, ${after.length} crossing(s) not kept for the next run: ${describeError(error)}`,
    )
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
export { keepRetries, RETRY_KEY, retriesByOwner, settleRetries }
