import type { ReactNode } from 'react'
import { Form, Link } from 'react-router'
import {
  formatMultiplier,
  formatQuantity,
  formatWeight,
  OWED_WEIGHT,
  type Since,
} from '../lib/formats'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from './table'
import { Card, CurrencyChip, Dash, Money, StaleFlag } from './ui'

export interface CostBasisView {
  readonly amount: number
  readonly currency: string
}

export interface HoldingRowView {
  readonly id: number
  readonly name: string
  readonly symbol: string | null
  readonly currency: string | null
  readonly quantity: number | null
  readonly unitMultiplier: number
  readonly value: number | null
  readonly owed: boolean
  readonly cost: CostBasisView | null
  readonly staleSince: Since | null
  readonly flags: readonly string[]
  readonly closedOn: string | null
}

export interface HoldingGroupView {
  readonly key: string
  readonly title: string
  readonly meta: readonly string[]
  readonly subtotal: number
  readonly gross: number
  readonly owed: number
  readonly unvaluedCount: number
  readonly rows: readonly HoldingRowView[]
}

/** A group holding nothing but debt states the balance owed, as the dashboard does. */
function owedOnly(group: HoldingGroupView): boolean {
  return group.gross === 0 && group.owed > 0
}

function Quantity({ row }: { row: HoldingRowView }) {
  if (row.quantity === null) {
    return (
      <span className="text-ink-faint" title="Valued by hand, not per unit">
        —
      </span>
    )
  }
  return (
    <span className="tnum font-mono">
      {formatQuantity(row.quantity)}
      {row.unitMultiplier === 1 ? null : (
        <span className="ml-1 text-[0.72em] text-ink-faint">
          ×{formatMultiplier(row.unitMultiplier)}
        </span>
      )}
    </span>
  )
}

function Weight({ row, gross }: { row: HoldingRowView; gross: number }) {
  if (row.owed) {
    return <span className="text-ink-soft">{OWED_WEIGHT}</span>
  }
  const weight = formatWeight(row.value, gross)
  const tone = weight === '—' ? 'text-ink-faint' : 'text-ink-soft'
  return <span className={`tnum font-mono ${tone}`}>{weight}</span>
}

function Identity({
  row,
  className,
  absent = null,
}: {
  row: HoldingRowView
  className: string
  absent?: ReactNode
}) {
  return (
    <span className={`items-center gap-1.5 ${className}`}>
      {row.symbol === null ? (
        absent
      ) : (
        <span className="font-mono text-xs text-ink-soft">{row.symbol}</span>
      )}
      {row.currency === null ? null : <CurrencyChip code={row.currency} />}
    </span>
  )
}

function ReopenButton({ id }: { id: number }) {
  return (
    <Form method="post" className="inline">
      <input type="hidden" name="intent" value="reopen" />
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        className="text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline"
      >
        Reopen
      </button>
    </Form>
  )
}

function HoldingCell({ row }: { row: HoldingRowView }) {
  const notes: ReactNode[] = []
  if (row.staleSince !== null) {
    notes.push(<StaleFlag key="stale" since={row.staleSince} />)
  }
  for (const flag of row.flags) {
    notes.push(
      <span key={flag} className="text-xs text-flag">
        {flag}
      </span>,
    )
  }
  if (row.closedOn !== null) {
    notes.push(
      <span key="closed" className="text-xs text-ink-faint">
        closed {row.closedOn}
      </span>,
      <ReopenButton key="reopen" id={row.id} />,
    )
  }
  const identity =
    row.symbol === null && row.currency === null ? null : (
      <Identity key="identity" row={row} className="inline-flex sm:hidden" />
    )
  const phoneOnly = notes.length === 0 ? 'sm:hidden' : ''
  const line = identity === null ? notes : [identity, ...notes]
  return (
    <div>
      <p className="font-medium">
        <Link to={`/holdings/${row.id}/edit`} className="underline-offset-2 hover:underline">
          {row.name}
        </Link>
      </p>
      {line.length > 0 ? (
        <div className={`mt-0.5 flex flex-wrap items-center gap-x-3 ${phoneOnly}`}>{line}</div>
      ) : null}
    </div>
  )
}

export function HoldingGroup({
  group,
  baseCurrency,
  showCost,
  muted = false,
}: {
  group: HoldingGroupView
  baseCurrency: string
  showCost: boolean
  muted?: boolean
}) {
  return (
    <Card className={`px-4 sm:px-5 ${muted ? 'opacity-75' : ''}`}>
      <header className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 pt-4 pb-3">
        <div>
          <h3 className="font-display text-lg font-medium tracking-tightest">{group.title}</h3>
          {group.meta.length > 0 ? (
            <p className="mt-0.5 text-xs text-ink-faint">{group.meta.join(' · ')}</p>
          ) : null}
        </div>
        <div className="text-right">
          <Money amount={owedOnly(group) ? group.owed : group.subtotal} currency={baseCurrency} />
          {owedOnly(group) ? <p className="mt-0.5 text-xs text-ink-soft">{OWED_WEIGHT}</p> : null}
          {group.unvaluedCount > 0 ? (
            <p className="mt-0.5 text-xs text-flag">{group.unvaluedCount} not valued</p>
          ) : null}
        </div>
      </header>
      <Ledger label={group.title}>
        <LedgerHead>
          <Th>Holding</Th>
          <Th collapse={true}>Symbol</Th>
          <Th align="right" collapse={true}>
            Quantity
          </Th>
          {showCost ? (
            <Th align="right" collapse={true}>
              Cost
            </Th>
          ) : null}
          <Th align="right">Value</Th>
          <Th align="right">Weight</Th>
        </LedgerHead>
        <LedgerBody>
          {group.rows.map((row) => (
            <Row key={row.id}>
              <Td>
                <HoldingCell row={row} />
              </Td>
              <Td collapse={true}>
                <Identity row={row} className="flex" absent={<Dash />} />
              </Td>
              <Td align="right" collapse={true}>
                <Quantity row={row} />
              </Td>
              {showCost ? (
                <Td align="right" collapse={true}>
                  {row.cost === null ? (
                    <Dash />
                  ) : (
                    <Money
                      amount={row.cost.amount}
                      currency={row.cost.currency}
                      className="text-xs text-ink-soft"
                    />
                  )}
                </Td>
              ) : null}
              <Td align="right">
                {row.value === null ? (
                  <Dash />
                ) : (
                  <Money amount={row.value} currency={baseCurrency} />
                )}
              </Td>
              <Td align="right">
                <Weight row={row} gross={group.gross} />
              </Td>
            </Row>
          ))}
        </LedgerBody>
      </Ledger>
    </Card>
  )
}

export function HoldingStack({
  groups,
  baseCurrency,
  showCost,
  muted = false,
}: {
  groups: readonly HoldingGroupView[]
  baseCurrency: string
  showCost: boolean
  muted?: boolean
}) {
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <HoldingGroup
          key={group.key}
          group={group}
          baseCurrency={baseCurrency}
          showCost={showCost}
          muted={muted}
        />
      ))}
    </div>
  )
}

export function QuietSection({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="border-t border-hairline pt-5">
      <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-ink-soft">
        {summary}
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  )
}
