/** What a file field of the imports offers to choose. By name only: every system knows these. */
export const LIST_FILES = '.xlsx,.xls,.csv,.tsv,.txt,.pdf'

/** How well the start of a list fits an import. */
export type Fit = (text: string) => number

/** The same for the holdings of a fund, which its house also prints as a PDF, but only in part. */
export const FUND_FILES = '.xlsx,.xls,.csv,.tsv,.txt'
