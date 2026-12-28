const quoted = (text: string): string =>
  /["\t\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text

/** One row as spreadsheets copy it: a tab between cells, and quotes around what would break it. */
export const tabSeparated = (cells: readonly string[]): string => cells.map(quoted).join('\t')
