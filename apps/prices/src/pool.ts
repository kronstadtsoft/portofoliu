const CMS_WRITE_CONCURRENCY = 4

interface MapLimitedOptions {
  readonly staggerMs?: number
  readonly signal?: AbortSignal
}

const waitFor = (ms: number, signal?: AbortSignal): Promise<void> => {
  if (ms <= 0 || signal?.aborted === true) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

const mapLimited = async <T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
  options: MapLimitedOptions = {},
): Promise<readonly R[]> => {
  const results: R[] = []
  const queue = items.entries()
  const staggerMs = options.staggerMs ?? 0
  const { signal } = options
  let failed = false
  const drain = async (slot: number): Promise<void> => {
    if (staggerMs > 0 && slot > 0) {
      await waitFor(slot * staggerMs, signal)
    }

    for (const [index, item] of queue) {
      if (failed) {
        return
      }

      results[index] = await work(item).catch((error: unknown) => {
        failed = true

        throw error
      })
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, (_, slot) => drain(slot)))

  return results
}

export type { MapLimitedOptions }
export { CMS_WRITE_CONCURRENCY, mapLimited, waitFor }
