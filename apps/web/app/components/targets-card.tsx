import type { TargetRow } from '@portfolio/shared'
import { said, t } from '../i18n/text'
import { formatNumber, rounded } from '../lib/formats'
import { categoryLabel } from '../lib/targets'
import { Ledger, LedgerBody, LedgerHead, Row, Td, Th } from './table'
import { AccentLink, Card, KICKER, Money } from './ui'

const POINT_DIGITS = 1

/** How far each category is from the share the member wants, in points and in money. */
export function TargetsCard({ rows, currency }: { rows: readonly TargetRow[]; currency: string }) {
  return (
    <Card className="min-w-0 p-6 max-sm:p-5 lg:col-span-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={KICKER}>{t('Targets')}</h2>
        <span className="text-sm" data-print="hide">
          <AccentLink to="/targets">{t('Change targets')}</AccentLink>
        </span>
      </div>
      <Ledger label={t('Distance from the targets')}>
        <LedgerHead>
          <Th>{t('Category')}</Th>
          <Th align="right">{t('Now')}</Th>
          <Th align="right">{t('Target')}</Th>
          <Th align="right" flush={true}>
            {t('Distance')}
          </Th>
        </LedgerHead>
        <LedgerBody>
          {rows.map((row) => (
            <Row key={row.key}>
              <Td>{said(categoryLabel(row.key))}</Td>
              <Td align="right">
                <span className="tnum font-mono">{formatNumber(row.share, POINT_DIGITS)}%</span>
              </Td>
              <Td align="right">
                <span className="tnum font-mono">{formatNumber(row.target, POINT_DIGITS)}%</span>
              </Td>
              <Td align="right" flush={true}>
                <TargetDistance row={row} currency={currency} />
              </Td>
            </Row>
          ))}
        </LedgerBody>
      </Ledger>
    </Card>
  )
}

function TargetDistance({ row, currency }: { row: TargetRow; currency: string }) {
  const points = rounded(row.points, POINT_DIGITS)
  if (points === 0) {
    return <span className="text-ink-soft">{t('on target')}</span>
  }
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <span>
        {t(points > 0 ? '{number} points over' : '{number} points under', {
          number: formatNumber(Math.abs(points), POINT_DIGITS),
        })}
      </span>
      <Money
        amount={Math.abs(row.amount)}
        currency={currency}
        whole={true}
        className="text-xs text-ink-faint"
      />
    </span>
  )
}
