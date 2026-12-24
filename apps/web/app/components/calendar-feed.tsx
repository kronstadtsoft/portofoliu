import { Form } from 'react-router'
import { CopyButton } from './copy-button'
import { AccentLink, Button, CODE_VALUE, Notice } from './ui'

export const CALENDAR_FEED_LEDE =
  'A private link that shows your calendar entries in Apple, Google or Outlook Calendar. It ' +
  'holds their titles, days and types, and no notes, holdings or amounts.'

/** The link, straight after it was made. It cannot be shown again, since only its hash is kept. */
function NewFeedLink({ url }: { url: string }) {
  return (
    <Notice title="Your calendar link">
      <code className={CODE_VALUE}>{url}</code>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <CopyButton value={url} />
        <AccentLink href={url.replace(/^https?:/u, 'webcal:')}>Open in my calendar app</AccentLink>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-ink-soft">
        Copy it now: it is not shown again. In Google Calendar, use Other calendars, From URL.
        Anyone with the link can read these entries. A calendar app reads it again a few times a
        day, so a change can take some hours to appear.
      </p>
    </Notice>
  )
}

export function CalendarFeed({
  url,
  since,
  error,
}: {
  url: string | null
  since: string | null
  error: string | null
}) {
  return (
    <div className="space-y-4">
      {error === null ? null : <Notice tone="alert">{error}</Notice>}
      {url === null ? null : <NewFeedLink url={url} />}
      {since === null ? null : (
        <p className="text-sm text-ink-soft">A link made on {since} is in use.</p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Form method="post">
          <input type="hidden" name="intent" value="calendar-feed-create" />
          <Button variant="quiet">{since === null ? 'Create a link' : 'Replace the link'}</Button>
        </Form>
        {since === null ? null : (
          <Form method="post">
            <input type="hidden" name="intent" value="calendar-feed-end" />
            <Button variant="quiet">Turn the link off</Button>
          </Form>
        )}
      </div>
      {since === null ? null : (
        <p className="text-xs text-ink-faint">A new link ends the one before it.</p>
      )}
    </div>
  )
}
