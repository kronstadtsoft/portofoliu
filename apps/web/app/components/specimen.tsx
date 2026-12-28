import type { HoldingKind } from '@portfolio/shared'
import { useId } from 'react'
import { said } from '../i18n/text'
import { categorySlices } from '../lib/categories'
import { formatWeight, OWED_WEIGHT } from '../lib/formats'
import { Donut, DonutLegend } from './charts'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from './table'
import { Card, CurrencyChip, KICKER, Money } from './ui'

interface SpecimenRow {
  readonly name: string
  readonly kind: HoldingKind
  readonly value: number
}

const CURRENCY = 'EUR'

/** The one priced position, so the ledger row and the assistant's reply cannot disagree. */
export const SPECIMEN_ETF = { name: 'World equity index ETF', units: 340, price: 113 } as const

const PRICE_FORMAT = new Intl.NumberFormat('en-IE', { minimumFractionDigits: 2 })

/** Invented figures, labelled as such wherever they are shown. No member's ledger looks like this. */
export const SPECIMEN_ROWS: readonly SpecimenRow[] = [
  { name: 'Flat, two rooms', kind: 'real-estate', value: 185_000 },
  { name: 'Mortgage on the flat', kind: 'liability', value: 96_500 },
  { name: SPECIMEN_ETF.name, kind: 'etf', value: SPECIMEN_ETF.units * SPECIMEN_ETF.price },
  { name: 'Savings account', kind: 'cash', value: 12_400 },
  { name: 'Gold, ten coins', kind: 'gold', value: 6900 },
]

const ROWS = SPECIMEN_ROWS

/** The rows a phone shows; the rest fold away so the figures stay legible. */
export const PHONE_ROWS = 3

const owes = (row: SpecimenRow): boolean => row.kind === 'liability'

const gross = ROWS.filter((row) => !owes(row)).reduce((sum, row) => sum + row.value, 0)

const signed = (row: SpecimenRow): number => (owes(row) ? -row.value : row.value)

const net = ROWS.reduce((sum, row) => sum + signed(row), 0)

const folded = ROWS.slice(PHONE_ROWS)

const foldedNet = folded.reduce((sum, row) => sum + signed(row), 0)

const slices = categorySlices(ROWS)

/**
 * A ledger drawn with the dashboard's own components and an invented set of holdings, so a
 * visitor sees the shape of the thing before joining. Nothing in it can be focused or followed.
 */
export function Specimen() {
  const caption = useId()
  return (
    <figure aria-labelledby={caption}>
      <Card className="px-5 py-6 sm:px-7 sm:py-7">
        <p className={KICKER}>Specimen ledger · invented figures</p>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <div>
            <p className="text-xs text-ink-soft">Net worth</p>
            <Money
              amount={net}
              currency={CURRENCY}
              whole={true}
              display={true}
              className="mt-1 block text-4xl font-medium leading-none tracking-tightest"
            />
          </div>
          <div className="flex items-center gap-5 max-sm:hidden">
            <Donut slices={slices} size={96} />
            <div className="w-64">
              <DonutLegend slices={slices} currency={CURRENCY} />
            </div>
          </div>
        </div>
        <div className="mt-6">
          <Ledger label="Specimen holdings, invented">
            <LedgerHead>
              <Th>Holding</Th>
              <Th align="right">Value</Th>
              <Th align="right" flush={true}>
                Weight
              </Th>
            </LedgerHead>
            <LedgerBody>
              {ROWS.map((row, index) => (
                <Row key={row.name} className={index >= PHONE_ROWS ? 'max-sm:hidden' : ''}>
                  <Td>
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      {row.name}
                      <CurrencyChip code={CURRENCY} />
                    </span>
                  </Td>
                  <Td align="right">
                    <Money amount={row.value} currency={CURRENCY} owed={owes(row)} whole={true} />
                  </Td>
                  <Td align="right" flush={true}>
                    <span className="tnum font-mono text-ink-soft">
                      {owes(row) ? said(OWED_WEIGHT) : formatWeight(row.value, gross)}
                    </span>
                  </Td>
                </Row>
              ))}
              <tr className="sm:hidden">
                <td className="py-3 pr-3 text-ink-soft">
                  {folded.length} more holding{folded.length === 1 ? '' : 's'}
                </td>
                <td className="py-3 pr-3 text-right">
                  <Money
                    amount={foldedNet}
                    currency={CURRENCY}
                    whole={true}
                    className="text-ink-soft"
                  />
                </td>
                <td />
              </tr>
            </LedgerBody>
          </Ledger>
        </div>
      </Card>
      <figcaption id={caption} className="mt-3 text-xs leading-relaxed text-ink-faint">
        Every member’s ledger starts empty. This one is made up, to show the shape.
      </figcaption>
    </figure>
  )
}

/** Two invented lines, to show what talking to the ledger through an assistant is like. */
export function AssistantExchange() {
  return (
    <figure className="rounded-md border border-hairline bg-surface px-5 py-4 font-mono text-[13px] leading-relaxed">
      <figcaption className={`mb-2 font-sans ${KICKER}`}>With an assistant · invented</figcaption>
      <p>
        <span className="text-ink-faint">You: </span>I hold {SPECIMEN_ETF.units} units of the world
        equity ETF now.
      </p>
      <p className="mt-1 text-ink-soft">
        <span className="text-ink-faint">Assistant: </span>Updated {SPECIMEN_ETF.name} to{' '}
        {SPECIMEN_ETF.units} units. At {PRICE_FORMAT.format(SPECIMEN_ETF.price)} {CURRENCY} that is{' '}
        {PRICE_FORMAT.format(SPECIMEN_ETF.units * SPECIMEN_ETF.price)} {CURRENCY}.
      </p>
    </figure>
  )
}
