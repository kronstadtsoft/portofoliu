import { Donut, DonutLegend, Sparkline } from '../components/charts'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from '../components/table'
import {
  Button,
  Card,
  CurrencyChip,
  Delta,
  Money,
  PageHeading,
  StaleFlag,
  Stat,
  StatusPill,
} from '../components/ui'

export function meta() {
  return [{ title: 'Design — Portofoliu' }]
}

const SLICES = [
  { label: 'Real estate', value: 100_000 },
  { label: 'Stocks', value: 16_894 },
  { label: 'Cash', value: 13_812 },
  { label: 'Gold', value: 11_473 },
]

const TREND = [138.2, 139.1, 138.7, 140.2, 141.8, 141.1, 142.2]

const NET_WORTH_SINCE = { stamp: 'Fri 31 Jul, 23:45 UTC', day: 'Fri 31 Jul' }

const QUOTE_SINCE = { stamp: 'Sat 18 Apr, 09:00 UTC', day: 'Sat 18 Apr' }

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
        <Card className="flex items-center gap-8 p-6">
          <Donut slices={SLICES} size={148} />
          <div className="flex-1">
            <DonutLegend slices={SLICES} />
          </div>
        </Card>
        <Card className="flex flex-col justify-between p-6">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint">
            Seven days
          </p>
          <Sparkline points={TREND} />
          <p className="text-xs text-ink-soft">
            €138.2k → €142.2k · <Delta pct={2.89} />
          </p>
        </Card>
      </section>

      <section>
        <h2 className="mb-3 font-display text-xl font-medium tracking-tightest">Holdings</h2>
        <Card className="px-5">
          <Ledger label="Holdings">
            <LedgerHead>
              <Th>Holding</Th>
              <Th>Account</Th>
              <Th align="right">Quantity</Th>
              <Th align="right">Price</Th>
              <Th align="right">Value</Th>
              <Th align="right">Weight</Th>
            </LedgerHead>
            <LedgerBody>
              <Row>
                <Td>
                  Apple <CurrencyChip code="USD" />
                </Td>
                <Td>Interactive Brokers</Td>
                <Td align="right">
                  <span className="tnum font-mono">10</span>
                </Td>
                <Td align="right">
                  <Money amount={308.91} currency="USD" />
                </Td>
                <Td align="right">
                  <Money amount={2689.68} currency="EUR" />
                </Td>
                <Td align="right">
                  <span className="tnum font-mono text-ink-soft">1.9%</span>
                </Td>
              </Row>
              <Row>
                <Td>
                  ASML <CurrencyChip code="EUR" />
                </Td>
                <Td>Interactive Brokers</Td>
                <Td align="right">
                  <span className="tnum font-mono">5</span>
                </Td>
                <Td align="right">
                  <Money amount={1434.2} currency="EUR" />
                </Td>
                <Td align="right">
                  <Money amount={7171.0} currency="EUR" />
                </Td>
                <Td align="right">
                  <span className="tnum font-mono text-ink-soft">5.0%</span>
                </Td>
              </Row>
              <Row>
                <Td>
                  Gold, 100g <CurrencyChip code="USD" />
                </Td>
                <Td>Home safe</Td>
                <Td align="right">
                  <span className="tnum font-mono">100</span>
                </Td>
                <Td align="right">
                  <Money amount={4098.6} currency="USD" />
                </Td>
                <Td align="right">
                  <Money amount={11_473.47} currency="EUR" />
                </Td>
                <Td align="right">
                  <span className="tnum font-mono text-ink-soft">8.1%</span>
                </Td>
              </Row>
            </LedgerBody>
          </Ledger>
        </Card>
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
