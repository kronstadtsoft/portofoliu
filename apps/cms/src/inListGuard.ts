import { IN_VALUES_PER_QUERY } from '@portfolio/shared'

const IN_OPERATOR = /\[(?:not_)?in\]$/

const ARRAY_INDEX = /\[\d*\]$/

const inListRefusal = (search: URLSearchParams): string | null => {
  const lists = new Set<string>()
  let count = 0

  for (const [key, value] of search) {
    const list = key.replace(ARRAY_INDEX, '')

    if (IN_OPERATOR.test(list)) {
      lists.add(list)
      count += value.split(',').length
    }
  }

  return count > IN_VALUES_PER_QUERY
    ? `${count} [in] values in ${[...lists].join(', ')}. A query takes at most ` +
        `${IN_VALUES_PER_QUERY}; split the values into several requests.`
    : null
}

export { inListRefusal }
