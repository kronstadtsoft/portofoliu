import { asArray, asFiniteNumber, asRecord } from '@portfolio/shared'
import { rowId } from '../hooks/accountArchive'

type Row = Record<string, unknown>

type Cell = string | number | boolean | null | undefined

const BYTE_ORDER_MARK = String.fromCodePoint(0xfe_ff)

// A spreadsheet runs a cell that opens with one of these as a formula. A leading apostrophe
// makes it text, and the apostrophe itself is not shown.
const FORMULA_START = /^[=+\-@\t\r]/

const NEEDS_QUOTES = /[",\r\n]/

const csvCell = (value: Cell): string => {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value !== 'string') {
    return String(value)
  }
  const text = FORMULA_START.test(value) ? `'${value}` : value
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

// The byte-order mark is what makes Excel read the file as UTF-8, so names with diacritics
// arrive intact.
const toCsv = (header: readonly string[], rows: readonly (readonly Cell[])[]): string =>
  `${BYTE_ORDER_MARK}${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`

const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null)

const dayOf = (value: unknown): string | null => textOf(value)?.slice(0, 10) ?? null

const rowsOf = (value: unknown): readonly Row[] =>
  (asArray(value) ?? []).map((entry) => asRecord(entry) ?? {})

const accountsCsv = (accounts: readonly Row[]): string =>
  toCsv(
    ['id', 'name', 'type', 'institution', 'currency', 'archived', 'notes'],
    accounts.map((account) => [
      asFiniteNumber(account['id']),
      textOf(account['name']),
      textOf(account['type']),
      textOf(account['institution']),
      textOf(account['currency']),
      account['archived'] === true,
      textOf(account['notes']),
    ]),
  )

const latestOf = (snapshots: readonly Row[]): Row | null =>
  snapshots.reduce<Row | null>((latest, snapshot) => {
    const date = textOf(snapshot['date']) ?? ''
    return latest === null || date > (textOf(latest['date']) ?? '') ? snapshot : latest
  }, null)

/**
 * The snapshots as the tables need them. Each stored breakdown lists every holding on that day,
 * which over years is more than an isolate holds, and only the latest one is read again.
 */
const slimSnapshots = (snapshots: readonly Row[]): readonly Row[] => {
  const latest = latestOf(snapshots)
  return snapshots.map((snapshot) => {
    if (snapshot === latest) {
      return snapshot
    }
    const { grossAssets, totalLiabilities } = asRecord(snapshot['breakdown']) ?? {}
    return { ...snapshot, breakdown: { grossAssets, totalLiabilities } }
  })
}

const valuationsOf = (snapshot: Row | null): Map<unknown, Row> => {
  const rows = rowsOf(asRecord(snapshot?.['breakdown'])?.['holdings'])
  return new Map(rows.map((row) => [row['holdingId'], row]))
}

const holdingsCsv = (
  holdings: readonly Row[],
  accounts: readonly Row[],
  snapshots: readonly Row[],
): string => {
  const accountNames = new Map(accounts.map((account) => [account['id'], account['name']]))
  const latest = latestOf(snapshots)
  const valuations = valuationsOf(latest)
  const valuedOn = dayOf(latest?.['date'])
  const base = textOf(latest?.['baseCurrency'])
  return toCsv(
    [
      'id',
      'name',
      'account',
      'kind',
      'valuation',
      'lifecycle',
      'symbol',
      'quantity',
      'unit multiplier',
      'cost basis',
      'cost basis currency',
      'manual value',
      'manual value currency',
      'closed on',
      'unit price',
      'price currency',
      'value in price currency',
      'value',
      'value currency',
      'valued on',
      'notes',
    ],
    holdings.map((holding) => {
      const cost = asRecord(holding['costBasis'])
      const manual = asRecord(holding['manualValue'])
      const valued = valuations.get(holding['id'])
      const value = asFiniteNumber(valued?.['value'])
      return [
        asFiniteNumber(holding['id']),
        textOf(holding['name']),
        textOf(accountNames.get(rowId(holding['account']))),
        textOf(holding['kind']),
        textOf(holding['valuation']),
        textOf(holding['lifecycle']),
        textOf(holding['symbol']),
        asFiniteNumber(holding['quantity']),
        asFiniteNumber(holding['unitMultiplier']),
        asFiniteNumber(cost?.['amount']),
        textOf(cost?.['currency']),
        asFiniteNumber(manual?.['amount']),
        textOf(manual?.['currency']),
        dayOf(holding['closedAt']),
        asFiniteNumber(valued?.['unitPrice']),
        textOf(valued?.['nativeCurrency']),
        asFiniteNumber(valued?.['nativeValue']),
        value,
        value === undefined ? null : base,
        value === undefined ? null : valuedOn,
        textOf(holding['notes']),
      ]
    }),
  )
}

const snapshotsCsv = (snapshots: readonly Row[]): string =>
  toCsv(
    ['date', 'currency', 'net worth', 'assets', 'debts', 'holdings valued', 'holdings not valued'],
    [...snapshots]
      .sort((a, b) => (textOf(a['date']) ?? '').localeCompare(textOf(b['date']) ?? ''))
      .map((snapshot) => {
        const breakdown = asRecord(snapshot['breakdown'])
        return [
          dayOf(snapshot['date']),
          textOf(snapshot['baseCurrency']),
          asFiniteNumber(snapshot['totalValue']),
          asFiniteNumber(breakdown?.['grossAssets']),
          asFiniteNumber(breakdown?.['totalLiabilities']),
          asFiniteNumber(snapshot['valuedCount']),
          asFiniteNumber(snapshot['unvaluedCount']),
        ]
      }),
  )

const transactionsCsv = (transactions: readonly Row[], holdings: readonly Row[]): string => {
  const names = new Map(holdings.map((holding) => [holding['id'], holding['name']]))
  return toCsv(
    [
      'id',
      'date',
      'type',
      'holding id',
      'holding',
      'quantity',
      'amount',
      'currency',
      'tax withheld',
      'changed the holding',
      'notes',
    ],
    [...transactions]
      .sort((a, b) => (textOf(a['date']) ?? '').localeCompare(textOf(b['date']) ?? ''))
      .map((entry) => {
        const holding = rowId(entry['holding'])
        return [
          asFiniteNumber(entry['id']),
          dayOf(entry['date']),
          textOf(entry['type']),
          holding,
          textOf(names.get(holding)),
          asFiniteNumber(entry['quantity']),
          asFiniteNumber(entry['amount']),
          textOf(entry['currency']),
          asFiniteNumber(entry['taxWithheld']),
          entry['changesHolding'] === true,
          textOf(entry['notes']),
        ]
      }),
  )
}

export type { Cell, Row }
export {
  accountsCsv,
  csvCell,
  dayOf,
  holdingsCsv,
  rowsOf,
  slimSnapshots,
  snapshotsCsv,
  textOf,
  toCsv,
  transactionsCsv,
}
