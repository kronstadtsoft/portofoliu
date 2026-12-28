import type { ExpectedHolding, ExpectedIncome } from '@portfolio/shared'
import { Link } from 'react-router'
import { counted, formatMonth, formatNumber, formatQuantity } from '../lib/formats'
import { ShareBars } from './charts'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from './table'
import { Card, KICKER, Money, QUIET_LINK } from './ui'

const pctOf = (pct: number | null): string => (pct === null ? '—' : `${formatNumber(pct, 1)}%`)

function basisLine({ payments, perUnit, currency }: ExpectedHolding): string {
  return payments === null || perUnit === null
    ? 'What you recorded in the last 12 months'
    : `${counted(payments, 'dividend', 'dividends')}, ${formatQuantity(perUnit)} ${currency} a unit`
}

function Unknown({ unknown }: { unknown: ExpectedIncome['unknown'] }) {
  return unknown.length === 0 ? null : (
    <details className="text-xs text-ink-faint">
      <summary className="cursor-pointer">
        {counted(unknown.length, 'holding is', 'holdings are')} not in these figures
      </summary>
      <p className="mt-2">
        Nothing is known about what they pay: the source has no dividends for them or no amount to
        trust, as for shares priced in pence, or a stock split is recent. New holdings are read
        during the night. Income you record for them counts here.
      </p>
      <ul className="mt-2 space-y-1">
        {unknown.map(({ holdingId, name }) => (
          <li key={holdingId} className="[overflow-wrap:anywhere]">
            <Link to={`/holdings/${holdingId}/transactions`} className={QUIET_LINK}>
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** An estimate from the past. It says so beside the figure, since it looks like a promise. */
export function ExpectedIncomeSection({ expected }: { expected: ExpectedIncome | null }) {
  if (expected === null || expected.holdings.length + expected.unknown.length === 0) {
    return null
  }
  const { currency, total, yieldPct, yieldOnCostPct, months, holdings, unknown } = expected
  if (holdings.length === 0) {
    return (
      <section aria-label="Expected income" className="space-y-4">
        <div>
          <h2 className={KICKER}>Expected in the next 12 months</h2>
          <p className="mt-1 text-xs text-ink-faint">There is nothing to estimate from yet.</p>
        </div>
        <Unknown unknown={unknown} />
      </section>
    )
  }
  return (
    <section aria-label="Expected income" className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <div className="max-w-xl">
          <h2 className={KICKER}>Expected in the next 12 months</h2>
          <p className="mt-1 text-xs leading-relaxed text-ink-faint">
            An estimate before tax, at today’s exchange rates: what you hold now, if each holding
            pays the same as in its last year. A company can change or stop its dividend.
          </p>
        </div>
        <Money amount={total} currency={currency} className="text-lg" />
      </div>
      <Card className="min-w-0 px-4 pb-1 sm:px-5">
        <Ledger label="Expected income by holding">
          <LedgerHead>
            <Th>Holding</Th>
            <Th align="right">Yield</Th>
            <Th align="right">On cost</Th>
            <Th align="right" flush={true}>
              Expected
            </Th>
          </LedgerHead>
          <LedgerBody>
            {holdings.map((row) => (
              <Row key={row.holdingId}>
                <Td className="[overflow-wrap:anywhere]">
                  <Link to={`/holdings/${row.holdingId}/transactions`} className={QUIET_LINK}>
                    {row.name}
                  </Link>
                  <span className="mt-0.5 block text-xs text-ink-faint">{basisLine(row)}</span>
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  {pctOf(row.yieldPct)}
                </Td>
                <Td align="right" className="whitespace-nowrap">
                  {pctOf(row.yieldOnCostPct)}
                </Td>
                <Td align="right" flush={true} className="whitespace-nowrap">
                  <Money amount={row.amount} currency={currency} />
                </Td>
              </Row>
            ))}
            {holdings.length === 1 ? null : (
              <Row>
                <Td>All that pay</Td>
                <Td align="right">{pctOf(yieldPct)}</Td>
                <Td align="right">{pctOf(yieldOnCostPct)}</Td>
                <Td align="right" flush={true} className="whitespace-nowrap">
                  <Money amount={total} currency={currency} />
                </Td>
              </Row>
            )}
          </LedgerBody>
        </Ledger>
      </Card>
      <Card className="p-6 max-sm:p-5">
        <h3 className={KICKER}>By month</h3>
        <p className="mt-1 mb-4 text-xs text-ink-faint">
          A dividend is in the month of its ex-dividend day. The money usually comes some weeks
          later.
        </p>
        <ShareBars
          caption="Expected income by month"
          heading="Month"
          currency={currency}
          rows={months
            .filter(({ amount }) => amount > 0)
            .map(({ month, amount }) => ({
              key: month,
              name: formatMonth(new Date(`${month}-01T00:00:00.000Z`)),
              value: amount,
            }))}
        />
      </Card>
      <Unknown unknown={unknown} />
    </section>
  )
}
