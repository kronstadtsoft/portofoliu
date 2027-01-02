import { Donut, DonutLegend, TrendLine } from '../components/charts'
import { Specimen } from '../components/specimen'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  Button,
  Card,
  CurrencyChip,
  Delta,
  KICKER,
  Money,
  PageHeading,
  StaleFlag,
  Stat,
  StatusPill,
} from '../components/ui'
import { CATEGORIES, categoryColor } from '../lib/categories'

export function meta() {
  return [{ title: 'Design — Portofoliu' }]
}

/** A page for building the app, so members do not get it. */
export function loader() {
  if (import.meta.env.PROD) {
    throw new Response(null, { status: 404 })
  }
  return null
}

/** One slice per category, so the page shows the whole palette side by side. */
const SLICES = CATEGORIES.map((category, index) => ({
  key: category.key,
  label: category.label,
  color: categoryColor(category.token),
  value: 60_000 / (index + 1),
}))

const TREND = [138.2, 139.1, 138.7, 140.2, 141.8, 141.1, 142.2].map((value, index) => ({
  date: `2026-07-${String(25 + index).padStart(2, '0')}T00:00:00.000Z`,
  value: value * 1000,
}))

const NET_WORTH_SINCE = {
  at: '2026-07-31T20:45:00.000Z',
  stamp: 'Fri 31 Jul, 23:45',
  day: 'Fri 31 Jul',
}

const QUOTE_SINCE = {
  at: '2026-04-18T06:00:00.000Z',
  stamp: 'Sat 18 Apr, 09:00',
  day: 'Sat 18 Apr',
}

export default function Design() {
  return (
    <div className="space-y-10">
      <PageHeading
        kicker="Phase 3"
        title="Design system"
        aside={<Button variant="quiet">Refresh prices</Button>}
      />

      <section className="grid gap-6 sm:grid-cols-3">
        <Stat label="Net worth" footnote={<StaleFlag since={NET_WORTH_SINCE} />}>
          <Money amount={142_179.06} currency="EUR" />
        </Stat>
        <Stat label="Day" footnote="vs. yesterday's close">
          <Delta pct={0.84} />
        </Stat>
        <Stat label="Holdings" footnote="7 valued · 0 unvalued">
          <span className="tnum font-mono">7</span>
        </Stat>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card className="flex items-center gap-6 p-6 max-sm:flex-col">
          <Donut slices={SLICES} size={132} />
          <div className="w-full min-w-0 flex-1">
            <DonutLegend slices={SLICES} currency="EUR" />
          </div>
        </Card>
        <Card className="flex flex-col justify-between gap-4 p-6">
          <p className={KICKER}>Seven days</p>
          <TrendLine
            points={TREND}
            currency="EUR"
            label="Net worth over seven days: from 138,200 to 142,200 EUR, up 2.9%"
          />
          <p className="text-xs text-ink-soft">
            138,200 → 142,200 EUR · <Delta pct={2.89} />
          </p>
        </Card>
      </section>

      <section>
        <h2 className="mb-3 font-display text-xl font-medium tracking-tightest">Holdings</h2>
        <Card className="px-5">
          <Ledger label="Holdings">
            <LedgerHead>
              <Th>Holding</Th>
              <Th collapse="lg">Account</Th>
              <Th align="right" collapse="lg">
                Quantity
              </Th>
              <Th align="right" collapse="lg">
                Price
              </Th>
              <Th align="right">Value</Th>
              <Th align="right" flush={true}>
                Weight
              </Th>
            </LedgerHead>
            <LedgerBody>
              <Row>
                <Td>
                  Apple <CurrencyChip code="USD" />
                </Td>
                <Td collapse="lg">Interactive Brokers</Td>
                <Td align="right" collapse="lg">
                  <span className="tnum font-mono">10</span>
                </Td>
                <Td align="right" collapse="lg">
                  <Money amount={308.91} currency="USD" />
                </Td>
                <Td align="right">
                  <Money amount={2689.68} currency="EUR" />
                </Td>
                <Td align="right" flush={true}>
                  <span className="tnum font-mono text-ink-soft">1.9%</span>
                </Td>
              </Row>
              <Row>
                <Td>
                  ASML <CurrencyChip code="EUR" />
                </Td>
                <Td collapse="lg">Interactive Brokers</Td>
                <Td align="right" collapse="lg">
                  <span className="tnum font-mono">5</span>
                </Td>
                <Td align="right" collapse="lg">
                  <Money amount={1434.2} currency="EUR" />
                </Td>
                <Td align="right">
                  <Money amount={7171.0} currency="EUR" />
                </Td>
                <Td align="right" flush={true}>
                  <span className="tnum font-mono text-ink-soft">5.0%</span>
                </Td>
              </Row>
              <Row>
                <Td>
                  Gold, 100g <CurrencyChip code="USD" />
                </Td>
                <Td collapse="lg">Home safe</Td>
                <Td align="right" collapse="lg">
                  <span className="tnum font-mono">100</span>
                </Td>
                <Td align="right" collapse="lg">
                  <Money amount={4098.6} currency="USD" />
                </Td>
                <Td align="right">
                  <Money amount={11_473.47} currency="EUR" />
                </Td>
                <Td align="right" flush={true}>
                  <span className="tnum font-mono text-ink-soft">8.1%</span>
                </Td>
              </Row>
              <Row>
                <Td>
                  Mortgage <CurrencyChip code="EUR" />
                </Td>
                <Td collapse="lg">Bank</Td>
                <Td align="right" collapse="lg">
                  <span className="text-ink-faint">—</span>
                </Td>
                <Td align="right" collapse="lg">
                  <span className="text-ink-faint">—</span>
                </Td>
                <Td align="right">
                  <Money amount={60_000} currency="EUR" owed={true} />
                </Td>
                <Td align="right" flush={true}>
                  <span className="text-ink-soft">owed</span>
                </Td>
              </Row>
            </LedgerBody>
          </Ledger>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-medium tracking-tightest">Specimen</h2>
        <Specimen />
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-medium tracking-tightest">Research states</h2>
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill status="watchlist" />
          <StatusPill status="researching" />
          <StatusPill status="owned" />
          <StatusPill status="passed" />
          <StaleFlag since={QUOTE_SINCE} />
        </div>
        <div className="flex flex-wrap gap-3">
          <Button>Primary action</Button>
          <Button variant="quiet">Quiet action</Button>
        </div>
      </section>
    </div>
  )
}
