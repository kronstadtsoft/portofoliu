// D1 refuses a statement with more than 100 bound parameters. Every `[in]` value is one, and
// limit, offset and the other filters take more, so a probe failed at 99 owner ids.
const IN_VALUES_PER_QUERY = 50

const inBatches = <T>(values: readonly T[]): readonly (readonly T[])[] => {
  const distinct = [...new Set(values)]

  return Array.from({ length: Math.ceil(distinct.length / IN_VALUES_PER_QUERY) }, (_, index) =>
    distinct.slice(index * IN_VALUES_PER_QUERY, (index + 1) * IN_VALUES_PER_QUERY),
  )
}

export { IN_VALUES_PER_QUERY, inBatches }
