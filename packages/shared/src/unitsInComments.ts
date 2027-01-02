import type { ImportTable } from './importTable'

// As XTB writes a trade: `OPEN BUY 2 @ 45.30` is a purchase, `CLOSE BUY 2/5 @ 50.10` a sale of two
// out of five. A short position, `OPEN SELL`, has no holding to record it against.
const UNITS_IN_COMMENT =
  /^(?:open|close) buy (?<units>\d+(?:\.\d+)?)(?:\/\d+(?:\.\d+)?)? @ \d+(?:\.\d+)?$/iu

// XTB ends a symbol with the country, and the price sources with the exchange.
const EXCHANGE_OF: Readonly<Record<string, string>> = {
  US: '',
  UK: '.L',
  DE: '.DE',
  FR: '.PA',
  NL: '.AS',
  BE: '.BR',
  ES: '.MC',
  IT: '.MI',
  PT: '.LS',
  CH: '.SW',
  AT: '.VI',
  PL: '.WA',
  CZ: '.PR',
  RO: '.RO',
  SE: '.ST',
  DK: '.CO',
  NO: '.OL',
  FI: '.HE',
}

const SYMBOL_BY_COUNTRY = /^([A-Z0-9]+)\.([A-Z]{2})$/u

const bySource = (symbol: string): string => {
  const [, root = '', country = ''] = SYMBOL_BY_COUNTRY.exec(symbol) ?? []
  const exchange = EXCHANGE_OF[country]
  return exchange === undefined ? symbol : `${root}${exchange}`
}

/**
 * The table with a column of units, for a history that has them only inside its comments. Any
 * other table comes back as it was. Such a history also names its shares in its own way, so its
 * symbols are turned into those that the price sources know.
 */
const withUnitsFromComments = (table: ImportTable, symbolAt: number | undefined): ImportTable => {
  // Written as a formula, since the amounts beside them can have a comma for their decimals.
  const unitsIn = (cell: string): string => {
    const units = UNITS_IN_COMMENT.exec(cell)?.groups?.['units']
    return units === undefined ? '' : `=${units}`
  }
  const commentAt = table.headers.findIndex((_, at) =>
    table.rows.some((row) => unitsIn(row[at] ?? '') !== ''),
  )
  const hasInstrument = table.headers.some((header) => header.toLowerCase() === 'instrument')
  return commentAt === -1
    ? table
    : {
        ...table,
        // A report with both has the kind of the account as the product, not the name of the share.
        headers: [
          ...table.headers.map((header) =>
            hasInstrument && header.toLowerCase() === 'product' ? 'Product type' : header,
          ),
          'Quantity',
        ],
        rows: table.rows.map((row) => [
          ...table.headers.map((_, at) =>
            at === symbolAt ? bySource(row[at] ?? '') : (row[at] ?? ''),
          ),
          unitsIn(row[commentAt] ?? ''),
        ]),
      }
}

export { withUnitsFromComments }
