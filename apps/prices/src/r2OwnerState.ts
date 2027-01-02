import { describeError, parseJson } from '@portfolio/shared'
import { CMS_WRITE_CONCURRENCY, mapLimited } from './pool'

const R2_OWNER_CONCURRENCY = CMS_WRITE_CONCURRENCY

const R2_DELETE_BATCH_SIZE = 1000

const OWNER_ID_PATTERN = /^\d+$/

interface OwnerStateRead<T> {
  readonly entries: ReadonlyMap<number, T>
  readonly unreadableOwners: ReadonlySet<number>
  readonly listFailed: boolean
}

const ownerStateKey = (prefix: string, owner: number): string => `${prefix}${String(owner)}.json`

const ownerFromPrefixedKey = (prefix: string, key: string): number | null => {
  if (!key.startsWith(prefix) || !key.endsWith('.json')) {
    return null
  }

  const raw = key.slice(prefix.length, -'.json'.length)

  if (!OWNER_ID_PATTERN.test(raw)) {
    return null
  }

  const owner = Number(raw)

  return Number.isSafeInteger(owner) && owner > 0 ? owner : null
}

const listPrefixKeys = async (bucket: R2Bucket, prefix: string): Promise<readonly string[]> => {
  const keys: string[] = []
  let cursor: string | undefined

  do {
    const page = await bucket.list({
      prefix,
      ...(cursor === undefined ? {} : { cursor }),
    })

    keys.push(...page.objects.map((object) => object.key))
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)

  return keys
}

const readOwnerStates = async <T>(
  bucket: R2Bucket,
  options: {
    readonly prefix: string
    readonly owner: number | null
    readonly label: string
    readonly parse: (raw: unknown, owner: number, key: string) => T | null
    readonly errors: string[]
  },
): Promise<OwnerStateRead<T>> => {
  const { prefix, owner, label, parse, errors } = options
  let keys: readonly string[]

  if (owner === null) {
    try {
      keys = await listPrefixKeys(bucket, prefix)
    } catch (error) {
      errors.push(`${label} read: ${describeError(error)}`)

      return { entries: new Map(), unreadableOwners: new Set(), listFailed: true }
    }
  } else {
    keys = [ownerStateKey(prefix, owner)]
  }

  const entries = new Map<number, T>()
  const unreadableOwners = new Set<number>()

  await mapLimited(keys, R2_OWNER_CONCURRENCY, async (key) => {
    const keyOwner = ownerFromPrefixedKey(prefix, key)

    if (keyOwner === null) {
      return
    }

    try {
      const object = await bucket.get(key)

      if (object === null) {
        return
      }

      const parsed = parse(parseJson(await object.text()), keyOwner, key)

      if (parsed !== null) {
        entries.set(keyOwner, parsed)
      }
    } catch (error) {
      unreadableOwners.add(keyOwner)
      errors.push(`${label} read for owner ${String(keyOwner)}: ${describeError(error)}`)
    }
  })

  return { entries, unreadableOwners, listFailed: false }
}

const writeOwnerStates = async (
  bucket: R2Bucket,
  options: {
    readonly prefix: string
    readonly updates: readonly (readonly [number, unknown])[]
    readonly removed: readonly number[]
    readonly formatWriteError: (owner: number, error: unknown) => string
    readonly formatDeleteError: (error: unknown) => string
    readonly errors: string[]
  },
): Promise<ReadonlySet<number>> => {
  const { prefix, updates, removed, formatWriteError, formatDeleteError, errors } = options
  const failedOwners = new Set<number>()

  await mapLimited(updates, R2_OWNER_CONCURRENCY, async ([owner, payload]) => {
    try {
      await bucket.put(ownerStateKey(prefix, owner), JSON.stringify(payload), {
        httpMetadata: { contentType: 'application/json' },
      })
    } catch (error) {
      failedOwners.add(owner)
      errors.push(formatWriteError(owner, error))
    }
  })

  for (let offset = 0; offset < removed.length; offset += R2_DELETE_BATCH_SIZE) {
    const batch = removed.slice(offset, offset + R2_DELETE_BATCH_SIZE)

    try {
      await bucket.delete(batch.map((owner) => ownerStateKey(prefix, owner)))
    } catch (error) {
      errors.push(formatDeleteError(error))
    }
  }

  return failedOwners
}

export type { OwnerStateRead }
export {
  listPrefixKeys,
  ownerFromPrefixedKey,
  ownerStateKey,
  R2_DELETE_BATCH_SIZE,
  R2_OWNER_CONCURRENCY,
  readOwnerStates,
  writeOwnerStates,
}
