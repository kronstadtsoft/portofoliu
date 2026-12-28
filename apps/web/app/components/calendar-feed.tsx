import { Form } from 'react-router'
import { phrase, t } from '../i18n/text'
import type { CalendarLink } from '../lib/calendar-feed'
import type { FormFailure } from '../lib/payload-errors'
import { CopyButton } from './copy-button'
import { FailureNotice } from './form'
import { AccentLink, Button, CODE_VALUE, Notice, useBusy } from './ui'

export const CALENDAR_FEED_LEDE = phrase(
  'A private link that shows your calendar entries in Apple, Google or Outlook Calendar. It holds their titles, days and types, and no notes, holdings or amounts.',
)

/** The link, straight after it was made. It cannot be shown again, since only its hash is kept. */
function NewFeedLink({ url }: { url: string }) {
  return (
    <Notice title={t('Your calendar link')}>
      <code className={CODE_VALUE}>{url}</code>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <CopyButton value={url} />
        <AccentLink href={url.replace(/^https?:/u, 'webcal:')}>
          {t('Open in my calendar app')}
        </AccentLink>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-ink-soft">
        {t(
          'Copy it now: it is not shown again. In Google Calendar, use Other calendars, From URL. Anyone with the link can read these entries. A calendar app reads it again a few times a day, so a change can take some hours to appear.',
        )}
      </p>
    </Notice>
  )
}

export function CalendarFeed({
  url,
  link,
  failure,
}: {
  url: string | null
  link: CalendarLink | null
  failure: FormFailure
}) {
  // Two links made at once would show one that the other has already ended.
  const busy = useBusy()
  return (
    <div className="space-y-4">
      <FailureNotice failure={failure} />
      {url === null ? null : <NewFeedLink url={url} />}
      {link === null ? null : (
        <p className="text-sm text-ink-soft">
          {t('A link made on {since} is in use. A new one ends it.', { since: link.since })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Form method="post" action="/settings">
          <input type="hidden" name="intent" value="calendar-feed-create" />
          <Button variant="quiet" disabled={busy}>
            {link === null ? t('Create a link') : t('Replace the link')}
          </Button>
        </Form>
        {link === null ? null : (
          <Form method="post" action="/settings">
            <input type="hidden" name="intent" value="calendar-feed-end" />
            <Button variant="quiet" disabled={busy}>
              {t('Turn the link off')}
            </Button>
          </Form>
        )}
      </div>
    </div>
  )
}
