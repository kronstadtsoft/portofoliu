import { type LedgerTransaction, TRANSACTION_TYPE_LABELS } from '@portfolio/shared'
import { Link } from 'react-router'
import { rich, said, t } from '../i18n/text'
import { formatDay } from '../lib/formats'
import { Quantity } from './holdings-ledger'
import { FOLDED, Ledger, LedgerBody, LedgerHead, Row, Td, Th } from './table'
import { Card, Dash, Money } from './ui'

/** The entries, latest first. With `names` each one also says which holding it belongs to. */
export function TransactionsTable({
  entries,
  names = null,
}: {
  entries: readonly LedgerTransaction[]
  names?: ReadonlyMap<number, string> | null
}) {
  return (
    <Card className="px-4 pb-1 sm:px-5">
      <Ledger label={t('Transactions')}>
        <LedgerHead>
          <Th>{t('Date')}</Th>
          <Th>{names === null ? t('Type') : t('Transaction')}</Th>
          <Th align="right" collapse="sm">
            {t('Quantity')}
          </Th>
          <Th align="right" flush={true}>
            {t('Amount')}
          </Th>
        </LedgerHead>
        <LedgerBody>
          {entries.map((entry) => (
            <Row key={entry.id}>
              <Td className="whitespace-nowrap">
                <Link
                  to={`/transactions/${entry.id}/edit`}
                  className="underline-offset-2 hover:underline"
                >
                  {formatDay(entry.day)}
                </Link>
              </Td>
              <Td>
                {said(TRANSACTION_TYPE_LABELS[entry.type])}
                {entry.quantity === null ? null : (
                  <span className={`text-ink-soft ${FOLDED.sm}`}>
                    {' '}
                    <Quantity quantity={entry.quantity} />
                  </span>
                )}
                {names === null ? null : (
                  <Link
                    to={`/holdings/${entry.holdingId}/transactions`}
                    className="block text-xs text-ink-soft underline-offset-2 [overflow-wrap:anywhere] hover:underline"
                  >
                    {names.get(entry.holdingId) ??
                      t('Holding {holdingId}', { holdingId: entry.holdingId })}
                  </Link>
                )}
                {entry.notes === null ? null : (
                  <span className="line-clamp-2 max-w-sm text-xs [overflow-wrap:anywhere] text-ink-faint">
                    {entry.notes}
                  </span>
                )}
              </Td>
              <Td align="right" collapse="sm" className="whitespace-nowrap">
                {entry.quantity === null ? <Dash /> : <Quantity quantity={entry.quantity} />}
              </Td>
              <Td align="right" flush={true} className="whitespace-nowrap">
                <Money amount={entry.amount} currency={entry.currency} />
                {entry.taxWithheld === null ? null : (
                  <span className="block text-xs text-ink-faint">
                    {rich('tax {amount}', {
                      amount: <Money amount={entry.taxWithheld} currency={entry.currency} />,
                    })}
                  </span>
                )}
              </Td>
            </Row>
          ))}
        </LedgerBody>
      </Ledger>
    </Card>
  )
}
