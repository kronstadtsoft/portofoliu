import type { GainView, HoldingKind, ValuationIssue } from '@portfolio/shared'
import { scopeOf } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { Form, Link } from 'react-router'
import { phrase, said, t } from '../i18n/text'
import { accountPath } from '../lib/account-scope'
import {
  formatMultiplier,
  formatQuantity,
  formatSignedPct,
  formatWeight,
  OWED_WEIGHT,
  rounded,
  type Since,
} from '../lib/formats'
import { Masked, useAmounts } from './amounts'
import { FOLDED, HEAD_ROW, Td } from './table'
import { Card, CurrencyChip, Dash, Money, NAME_LINK, QUIET_LINK, StaleFlag, toneFor } from './ui'

export interface CostBasisView {
  readonly amount: number
  readonly currency: string
}

export interface StaleDetail {
  readonly kind: 'price' | 'fx' | 'manual'
  readonly since: Since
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
  readonly gain: GainView | null
  readonly staleSince: Since | null
  readonly staleDetails?: readonly StaleDetail[]
  readonly flags: readonly string[]
  readonly closedOn: string | null
  /** The raw values behind `flags`, `about` and `closedOn`, which the phone app words itself. */
  readonly issues: readonly ValuationIssue[]
  readonly kind: HoldingKind
  readonly closedAt: string | null
  /** The account, institution and kind, for the search box. */
  readonly about: string
  /** The research note on the same price-feed symbol. */
  readonly noteId: number | null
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

/** A unit count, or a dash for a holding valued by hand as a whole. */
export function Quantity({
  quantity,
  unitMultiplier = 1,
}: {
  quantity: number | null
  unitMultiplier?: number
}) {
  const { hidden } = useAmounts()
  if (quantity === null) {
    return (
      <span className="text-ink-faint" title={t('Valued by hand, not per unit')}>
        —
      </span>
    )
  }
  if (hidden) {
    return <Masked className="tnum font-mono" />
  }
  return (
    <span className="tnum font-mono">
      {formatQuantity(quantity)}
      {unitMultiplier === 1 ? null : (
        <span className="ml-1 text-[0.72em] text-ink-faint">
          ×{formatMultiplier(unitMultiplier)}
        </span>
      )}
    </span>
  )
}

/** A share of everything owned, the same measure the dashboard uses. */
function Weight({ row, owned }: { row: HoldingRowView; owned: number }) {
  if (row.owed) {
    return <span className="text-ink-soft">{said(OWED_WEIGHT)}</span>
  }
  const weight = formatWeight(row.value, owned)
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
      <button type="submit" className={QUIET_LINK}>
        {t('Reopen')}
      </button>
    </Form>
  )
}

const STALE_DETAIL_LABELS: Record<StaleDetail['kind'], string> = {
  price: phrase('price not refreshed since'),
  fx: phrase('FX rate not refreshed since'),
  manual: phrase('manual value from'),
}

function staleDetailTitle(detail: StaleDetail): string {
  if (detail.kind === 'manual') {
    return t('Stale manual value. Last updated {stamp}. The figure may be out of date.', {
      stamp: detail.since.stamp,
    })
  }
  const subject = detail.kind === 'fx' ? t('FX rate') : t('price')
  return t(
    'Stale {subject}. No refresh has succeeded since {stamp}. The figure may be out of date.',
    { subject, stamp: detail.since.stamp },
  )
}

function HoldingCell({ row }: { row: HoldingRowView }) {
  const notes: ReactNode[] = []
  const details = row.staleDetails ?? []
  if (details.length > 0) {
    for (const detail of details) {
      notes.push(
        <StaleFlag
          key={`stale-${detail.kind}`}
          since={detail.since}
          label={said(STALE_DETAIL_LABELS[detail.kind])}
          title={staleDetailTitle(detail)}
        />,
      )
    }
  } else if (row.staleSince !== null) {
    notes.push(<StaleFlag key="stale" since={row.staleSince} />)
  }
  for (const flag of row.flags) {
    notes.push(
      <span key={flag} className="text-xs text-flag">
        {said(flag)}
      </span>,
    )
  }
  if (row.closedOn !== null) {
    notes.push(
      <span key="closed" className="text-xs text-ink-faint">
        {t('closed {closedOn}', { closedOn: row.closedOn })}
      </span>,
      <ReopenButton key="reopen" id={row.id} />,
    )
  }
  if (row.noteId !== null) {
    notes.push(
      <Link
        key="note"
        to={`/research/${row.noteId}`}
        aria-label={t('Research note on {name}', { name: row.name })}
        className={QUIET_LINK}
      >
        {t('Research note')}
      </Link>,
    )
  }
  const identity =
    row.symbol === null && row.currency === null ? null : (
      <Identity key="identity" row={row} className={`inline-flex flex-wrap ${FOLDED.lg}`} />
    )
  const foldedOnly = notes.length === 0 ? FOLDED.lg : ''
  const line = identity === null ? notes : [identity, ...notes]
  return (
    <div className="min-w-0">
      <p className="font-medium [overflow-wrap:anywhere]">
        <Link to={`/holdings/${row.id}/edit`} className="underline-offset-2 hover:underline">
          {row.name}
        </Link>
      </p>
      {line.length > 0 ? (
        <div className={`mt-0.5 flex flex-wrap items-center gap-x-3 ${foldedOnly}`}>{line}</div>
      ) : null}
    </div>
  )
}

export function Gain({ gain, className = '' }: { gain: GainView; className?: string }) {
  return (
    <span className={`tnum font-mono ${toneFor(gain.pct)} ${className}`}>
      {formatSignedPct(gain.pct)}
    </span>
  )
}

function GainCell({ gain }: { gain: GainView | null }) {
  if (gain === null) {
    return <Dash />
  }
  return (
    <span className="inline-flex flex-col items-end">
      <Gain gain={gain} className="text-sm" />
      <span className="text-xs text-ink-faint">
        {rounded(gain.amount, 2) > 0 ? '+' : ''}
        <Money amount={gain.amount} currency={gain.currency} />
      </span>
    </span>
  )
}

/**
 * A figure in the base currency: whole units below the wide layout, where the column must stay
 * narrow enough to leave the holding's name room, and to the cent beside the full ledger.
 */
function LedgerMoney({
  amount,
  currency,
  owed = false,
}: {
  amount: number
  currency: string
  owed?: boolean
}) {
  return (
    <>
      <Money amount={amount} currency={currency} owed={owed} className="max-lg:hidden" />
      <Money amount={amount} currency={currency} owed={owed} whole={true} className="lg:hidden" />
    </>
  )
}

const HEAD_CELL = 'sticky top-0 z-10 bg-surface py-2.5 font-medium whitespace-nowrap'

const PAD = 'pr-3 sm:pr-4'

/** Figures never wrap or spill: the table sizes their columns to the widest one. */
const FIGURE = 'whitespace-nowrap'

/** The last column ends at the card's own padding, which a phone needs for the name. */
const WEIGHT_CELL = 'sm:pl-2 text-right whitespace-nowrap'

function Head({ showCost }: { showCost: boolean }) {
  return (
    <thead>
      <tr className={HEAD_ROW}>
        <th scope="col" className={`${HEAD_CELL} ${PAD} w-full`}>
          {t('Holding')}
        </th>
        <th scope="col" className={`${HEAD_CELL} ${PAD} max-lg:hidden`}>
          {t('Symbol')}
        </th>
        <th scope="col" className={`${HEAD_CELL} ${PAD} text-right max-lg:hidden`}>
          {t('Quantity')}
        </th>
        {showCost ? (
          <>
            <th scope="col" className={`${HEAD_CELL} ${PAD} text-right max-lg:hidden`}>
              {t('Cost')}
            </th>
            <th scope="col" className={`${HEAD_CELL} ${PAD} text-right max-lg:hidden`}>
              <abbr title={t("Gain on cost, at today's rates")} className="no-underline">
                {t('Gain')}
              </abbr>
            </th>
          </>
        ) : null}
        <th scope="col" className={`${HEAD_CELL} ${PAD} text-right`}>
          {t('Value')}
        </th>
        <th scope="col" className={`${HEAD_CELL} ${WEIGHT_CELL}`}>
          {t('Weight')}
        </th>
      </tr>
    </thead>
  )
}

/** The columns between Holding and Value, which only a wide screen shows. */
function middleSpan(showCost: boolean): number {
  return showCost ? 4 : 2
}

/** The columns a phone shows: Holding, Value and Weight. */
const PHONE_COLUMNS = 3

/**
 * The group's name spans the columns a wide screen shows between Holding and Value, and sits
 * beside the subtotal in the Holding column on a tablet. Column spans cannot change with the
 * width, so each layout gets its own copy and the hidden ones are out of the accessibility
 * tree. A phone gives the name a row of its own, above the subtotal, so a long account name
 * keeps whole words while a large total keeps its column.
 */
function GroupTitle({
  group,
  span,
  className,
}: {
  group: HoldingGroupView
  span: number
  className: string
}) {
  const account = scopeOf(group.key.replace(/^account:/u, ''))
  return (
    <th
      scope="rowgroup"
      colSpan={span}
      className={`pt-6 pr-3 text-left align-bottom font-normal sm:pr-4 sm:pb-2 ${className}`}
    >
      <h2 className="font-display text-base font-medium tracking-tightest [overflow-wrap:anywhere] sm:text-lg">
        {account === null ? (
          group.title
        ) : (
          <Link to={accountPath(account)} className={NAME_LINK}>
            {group.title}
          </Link>
        )}
      </h2>
      {group.meta.length > 0 ? (
        <p className="mt-0.5 text-xs text-ink-faint">{group.meta.join(' · ')}</p>
      ) : null}
    </th>
  )
}

function GroupWeight({ group, owned }: { group: HoldingGroupView; owned: number }) {
  if (owedOnly(group)) {
    return <span className="text-xs text-ink-faint">{said(OWED_WEIGHT)}</span>
  }
  if (group.gross === 0) {
    return null
  }
  return <span className="tnum font-mono text-ink-soft">{formatWeight(group.gross, owned)}</span>
}

function GroupRows({
  group,
  baseCurrency,
  showCost,
  owned,
}: {
  group: HoldingGroupView
  baseCurrency: string
  showCost: boolean
  owned: number
}) {
  const debtOnly = owedOnly(group)
  return (
    <tbody className="border-t border-hairline first-of-type:border-t-0">
      <tr className="sm:hidden">
        <GroupTitle group={group} span={PHONE_COLUMNS} className="" />
      </tr>
      <tr data-group="head">
        <GroupTitle group={group} span={1 + middleSpan(showCost)} className="max-lg:hidden" />
        <GroupTitle group={group} span={1} className="max-sm:hidden lg:hidden" />
        <td className="sm:hidden" />
        <td className={`pt-1 pr-3 pb-2 text-right align-bottom sm:pt-6 sm:pr-4 ${FIGURE}`}>
          <LedgerMoney
            amount={debtOnly ? group.owed : group.subtotal}
            currency={baseCurrency}
            owed={debtOnly}
          />
          {group.unvaluedCount > 0 ? (
            <p className="mt-0.5 text-xs text-flag">
              {t('{unvaluedCount} not valued', { unvaluedCount: group.unvaluedCount })}
            </p>
          ) : null}
        </td>
        <td className={`pt-1 pb-2 align-bottom sm:pt-6 ${WEIGHT_CELL}`}>
          <GroupWeight group={group} owned={owned} />
        </td>
      </tr>
      {group.rows.map((row) => (
        <tr
          key={row.id}
          className="border-t border-hairline transition-colors hover:bg-accent-wash"
        >
          <Td>
            <HoldingCell row={row} />
          </Td>
          <Td collapse="lg">
            <Identity row={row} className="flex flex-wrap" absent={<Dash />} />
          </Td>
          <Td align="right" collapse="lg" className={FIGURE}>
            <Quantity quantity={row.quantity} unitMultiplier={row.unitMultiplier} />
          </Td>
          {showCost ? (
            <>
              <Td align="right" collapse="lg" className={FIGURE}>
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
              <Td align="right" collapse="lg" className={FIGURE}>
                <GainCell gain={row.gain} />
              </Td>
            </>
          ) : null}
          <Td align="right" className={FIGURE}>
            {row.value === null ? (
              <Dash />
            ) : (
              <LedgerMoney amount={row.value} currency={baseCurrency} owed={row.owed} />
            )}
            {row.gain === null ? null : (
              <span className={`block text-xs ${FOLDED.lg}`}>
                <Gain gain={row.gain} /> <span className="text-ink-faint">{t('on cost')}</span>
              </span>
            )}
          </Td>
          <td className={`py-3 ${WEIGHT_CELL}`}>
            <Weight row={row} owned={owned} />
          </td>
        </tr>
      ))}
    </tbody>
  )
}

/**
 * Every group in one table: one header, one set of columns, one tab stop. Each account or
 * category is a row group headed by its name and subtotal.
 */
export function HoldingTable({
  groups,
  baseCurrency,
  showCost,
  label,
  owned,
  muted = false,
}: {
  groups: readonly HoldingGroupView[]
  baseCurrency: string
  showCost: boolean
  label: string
  /** Everything owned across the ledger, which every weight is a share of. */
  owned: number
  muted?: boolean
}) {
  return (
    <Card className={`px-4 pb-2 sm:px-5 ${muted ? 'opacity-75' : ''}`}>
      <table aria-label={label} className="w-full border-collapse text-sm">
        <Head showCost={showCost} />
        {groups.map((group) => (
          <GroupRows
            key={group.key}
            group={group}
            baseCurrency={baseCurrency}
            showCost={showCost}
            owned={owned}
          />
        ))}
      </table>
    </Card>
  )
}

export function QuietSection({
  summary,
  open = false,
  children,
}: {
  summary: string
  open?: boolean
  children: ReactNode
}) {
  return (
    <details open={open} className="border-t border-hairline pt-5">
      <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-ink-soft">
        {summary}
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  )
}
