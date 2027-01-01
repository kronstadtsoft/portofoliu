import { Form, Link } from 'react-router'
import { InboxRow } from '../components/alert-inbox'
import { AlertRow } from '../components/alert-ui'
import { RouteErrorBoundary } from '../components/route-error'
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  KICKER,
  Notice,
  PageHeading,
  QUIET_LINK,
  useBusy,
} from '../components/ui'
import { said, t } from '../i18n/text'
import { type AlertInbox, INBOX_UNAVAILABLE } from '../lib/alerts'
import {
  acknowledgeEvent,
  acknowledgeEvents,
  changeAlert,
  readAlertsPage,
  type WatchedSubject,
} from '../lib/alerts.server'
import { cmsReader } from '../lib/cms-read.server'
import { cloudflareContext } from '../lib/context'
import { formatNumber } from '../lib/formats'
import { textOf } from '../lib/ledger-fields'
import { failureLines } from '../lib/payload-errors'
import type { Route } from './+types/alerts'

export function meta() {
  return [{ title: t('Alerts — Portofoliu') }]
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext)
  return await readAlertsPage(cmsReader(env, request), new Date())
}

/** What was refused, or null once it is done. */
export async function action({ request, context }: Route.ActionArgs): Promise<string | null> {
  const { env } = context.get(cloudflareContext)
  const cms = cmsReader(env, request)
  const form = await request.formData()
  const intent = textOf(form, 'intent')
  if (intent === 'acknowledge') {
    return await acknowledgeEvent(cms, form)
  }
  if (intent === 'acknowledge-all') {
    return await acknowledgeEvents(cms, form)
  }
  if (intent !== 'alert-pause' && intent !== 'alert-delete') {
    throw new Response(null, { status: 400 })
  }
  const failure = await changeAlert(cms, intent, form)
  return failure === null ? null : failureLines(failure).join(' ')
}

export const ErrorBoundary = RouteErrorBoundary

function More({ count }: { count: number }) {
  return count === 0 ? null : (
    <p className="mt-3 text-xs text-ink-faint">{t('and {more} more', { more: count })}</p>
  )
}

function Fired({ inbox }: { inbox: AlertInbox }) {
  const busy = useBusy()
  const { rows, more, unavailable } = inbox
  return (
    <Card className="px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className={KICKER}>{t('Fired')}</h2>
        {rows.length < 2 ? null : (
          <Form method="post">
            <input type="hidden" name="intent" value="acknowledge-all" />
            {rows.map(({ id }) => (
              <input key={id} type="hidden" name="eventId" value={id} />
            ))}
            <Button variant="quiet" disabled={busy}>
              {t('Acknowledge all of these')}
            </Button>
          </Form>
        )}
      </div>
      {unavailable || rows.length === 0 ? (
        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
          {unavailable ? said(INBOX_UNAVAILABLE) : t('Nothing new has fired.')}
        </p>
      ) : (
        <ul className="mt-1 divide-y divide-hairline">
          {rows.map((row) => (
            <InboxRow key={row.id} row={row} />
          ))}
        </ul>
      )}
      <More count={more} />
    </Card>
  )
}

function Cleared({ inbox: { rows, more, unavailable } }: { inbox: AlertInbox }) {
  return rows.length === 0 && !unavailable ? null : (
    <Card className="px-5 py-4">
      <h2 className={KICKER}>{t('Acknowledged before')}</h2>
      {unavailable ? (
        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{said(INBOX_UNAVAILABLE)}</p>
      ) : (
        <ul className="mt-1 divide-y divide-hairline">
          {rows.map((row) => (
            <InboxRow key={row.id} row={row} cleared={true} />
          ))}
        </ul>
      )}
      <More count={more} />
    </Card>
  )
}

function Watched({ subject: { name, to, blocked, rows } }: { subject: WatchedSubject }) {
  return (
    <li className="py-3">
      <h3 className="text-sm font-medium [overflow-wrap:anywhere]">
        <Link to={to} className={QUIET_LINK}>
          {name}
        </Link>
      </h3>
      {blocked === null ? null : (
        <p className="mt-1 max-w-prose text-xs leading-relaxed text-flag">{said(blocked)}</p>
      )}
      <ul className="divide-y divide-hairline">
        {rows.map((row) => (
          <AlertRow key={row.id} row={row} subject={name} />
        ))}
      </ul>
    </li>
  )
}

export default function Alerts({ loaderData, actionData }: Route.ComponentProps) {
  const { inbox, cleared, watched, driftPoints } = loaderData
  const quiet =
    watched.length === 0 &&
    driftPoints === null &&
    [inbox, cleared].every(({ rows, unavailable }) => rows.length === 0 && !unavailable)
  return (
    <div className="max-w-3xl space-y-8">
      <PageHeading kicker={t('Net worth')} title={t('Alerts')} />
      {typeof actionData === 'string' ? <Notice tone="alert">{said(actionData)}</Notice> : null}
      {quiet ? (
        <EmptyState
          title={t('No alerts yet')}
          action={<ButtonLink to="/holdings">{t('Choose a holding')}</ButtonLink>}
        >
          {t(
            'Open a holding with a price feed or a research note with a symbol, and add an alert there. All of them are then listed here.',
          )}
        </EmptyState>
      ) : (
        <>
          <Fired inbox={inbox} />
          <Card className="px-5 py-4">
            <h2 className={KICKER}>{t('Watching')}</h2>
            {driftPoints === null ? null : (
              <p className="py-3 text-sm leading-relaxed">
                {t('Alerts when a category is {points} points or more from its target.', {
                  points: formatNumber(driftPoints, 1).replace(/[.,]0$/u, ''),
                })}{' '}
                <Link to="/targets" className={QUIET_LINK}>
                  {t('Change targets')}
                </Link>
              </p>
            )}
            {watched.length === 0 && driftPoints !== null ? null : watched.length === 0 ? (
              <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                {t('Nothing is watched now. Add an alert on a holding or on a research note.')}
              </p>
            ) : (
              <ul className="divide-y divide-hairline">
                {watched.map((subject) => (
                  <Watched key={subject.key} subject={subject} />
                ))}
              </ul>
            )}
          </Card>
          <Cleared inbox={cleared} />
        </>
      )}
    </div>
  )
}
