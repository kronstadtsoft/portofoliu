/** What a file field of the imports offers to choose. By name only: every system knows these. */
export const LIST_FILES = '.xlsx,.xls,.csv,.tsv,.txt,.pdf'

/** How well the start of a list fits an import. */
export type Fit = (text: string) => number

/** The same for the holdings of a fund, which its house also prints as a PDF, but only in part. */
export const FUND_FILES = '.xlsx,.xls,.csv,.tsv,.txt'

/** The field that names the sheet to read, in a file with several. */
export const SHEET = 'sheet'

/** The sheet that a list comes from, in a file that has others too. */
export interface SheetRead {
  readonly name: string
  /** The names of all the sheets that hold something, in the order of the file. */
  readonly all: readonly string[]
}
