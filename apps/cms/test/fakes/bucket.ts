interface FakeBucketOptions {
  readonly refusesDelete?: boolean
  readonly refusesPut?: boolean
  readonly pageSize?: number
}

interface FakeBucket {
  readonly bucket: R2Bucket
  readonly keys: () => readonly string[]
}

const createFakeBucket = (
  initial: readonly string[] = [],
  journal: string[] = [],
  options: FakeBucketOptions = {},
): FakeBucket => {
  const stored = new Set(initial)
  const pageSize = options.pageSize ?? 1000

  const bucket = {
    put: (key: string) => {
      journal.push(`put:${key}`)
      if (options.refusesPut === true) {
        return Promise.reject(new Error('R2 refused the write'))
      }
      stored.add(key)
      return Promise.resolve({ key })
    },
    head: (key: string) => Promise.resolve(stored.has(key) ? { key } : null),
    delete: (keys: string | readonly string[]) => {
      const doomed = typeof keys === 'string' ? [keys] : keys
      journal.push(`r2delete:${doomed.join(',')}`)
      if (options.refusesDelete === true) {
        return Promise.reject(new Error('R2 is unavailable'))
      }
      for (const key of doomed) {
        stored.delete(key)
      }
      return Promise.resolve()
    },
    list: (args: { prefix?: string; cursor?: string }) => {
      const matching = [...stored]
        .filter((key) => key.startsWith(args.prefix ?? ''))
        .sort((left, right) => left.localeCompare(right))
      const start = args.cursor === undefined ? 0 : Number(args.cursor)
      const page = matching.slice(start, start + pageSize)
      const next = start + page.length
      const truncated = next < matching.length

      return Promise.resolve({
        objects: page.map((key) => ({ key })),
        truncated,
        ...(truncated ? { cursor: String(next) } : {}),
      })
    },
  }

  return {
    bucket: bucket as unknown as R2Bucket,
    keys: () => [...stored].sort((left, right) => left.localeCompare(right)),
  }
}

export type { FakeBucket }
export { createFakeBucket }
