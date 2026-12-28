/** What a file field of the imports offers to choose. By name only: every system knows these. */
export const LIST_FILES = '.xlsx,.xls,.csv,.tsv,.txt,.pdf'

/** How well the start of a list fits an import. */
export type Fit = (text: string) => number
