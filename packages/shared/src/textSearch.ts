const DIACRITIC_SHAPE = /[\u0300-\u036f]/g

/** Text without accents or case, so "timisoara" matches "Timișoara". */
export const folded = (text: string): string =>
  text.normalize('NFD').replace(DIACRITIC_SHAPE, '').toLowerCase()

/** Whether every word of the query appears in the text, in any order. A blank query matches. */
export function matchesSearch(query: string, text: string): boolean {
  const haystack = folded(text)
  return folded(query)
    .trim()
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}
