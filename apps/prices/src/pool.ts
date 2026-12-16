const mapLimited = async <T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<readonly R[]> => {
  const results: R[] = []
  const queue = items.entries()
  let failed = false
  const drain = async (): Promise<void> => {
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

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, drain))

  return results
}

export { mapLimited }
