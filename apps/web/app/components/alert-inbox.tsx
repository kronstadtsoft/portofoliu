import { Form, Link } from 'react-router'
import { said, t } from '../i18n/text'
import { type AlertInbox, firedLine, INBOX_UNAVAILABLE, type InboxLine } from '../lib/alerts'
import { QUIET_ACTION } from './alert-forms'
import { Card, KICKER, Money, QUIET_LINK, useBusy } from './ui'

/** An alert that fired. One that was cleared has nothing left to do. */
export function InboxRow({ row, cleared = false }: { row: InboxLine; cleared?: boolean }) {
  const busy = useBusy()
  const fired = firedLine(row.message)
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5 py-2.5">
      <div className="min-w-0">
        <p className="text-sm leading-relaxed">{fired}</p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-xs text-ink-faint">
          {row.price === null ? null : (
            <>
              <Money market={true} amount={row.price} currency={row.currency} />
              <span>·</span>
            </>
          )}
          <span>{row.ago}</span>
          {row.manageAt === null ? null : (
            <>
              <span>·</span>
              <Link
                to={row.manageAt}
                aria-label={`${t('Manage the alert')}: ${fired}`}
                className="underline-offset-2 hover:text-ink hover:underline"
              >
                {t('Manage the alert')}
              </Link>
            </>
          )}
        </p>
      </div>
      {cleared ? null : (
        <Form method="post">
          <input type="hidden" name="intent" value="acknowledge" />
          <input type="hidden" name="eventId" value={row.id} />
          <button
            type="submit"
            aria-label={`${t('Acknowledge')}: ${fired}`}
            disabled={busy}
            className={QUIET_ACTION}
          >
            {t('Acknowledge')}
          </button>
        </Form>
      )}
    </li>
  )
}

export function AlertInboxCard({ inbox }: { inbox: AlertInbox }) {
  if (inbox.unavailable) {
    return (
      <Card className="px-5 py-4">
        <p className={KICKER}>{t('Alerts')}</p>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{said(INBOX_UNAVAILABLE)}</p>
      </Card>
    )
  }
  if (inbox.rows.length === 0) {
    return null
  }
  return (
    <Card className="px-5 py-4">
      <p className={KICKER}>{t('Alerts')}</p>
      <ul className="mt-1 divide-y divide-hairline">
        {inbox.rows.map((row) => (
          <InboxRow key={row.id} row={row} />
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap gap-x-2 text-xs text-ink-faint">
        {inbox.more === 0 ? null : <span>{t('and {more} more', { more: inbox.more })}</span>}
        <Link to="/alerts" className={QUIET_LINK}>
          {t('See all your alerts')}
        </Link>
      </p>
    </Card>
  )
}
