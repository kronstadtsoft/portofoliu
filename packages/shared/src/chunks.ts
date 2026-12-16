const chunks = <T>(items: readonly T[], size: number): readonly (readonly T[])[] => {
  const batches: (readonly T[])[] = []

  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size))
  }

  return batches
}

export { chunks }
