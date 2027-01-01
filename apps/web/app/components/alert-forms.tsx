import type { ReactNode } from 'react'
import { Form } from 'react-router'
import { Button, useBusy } from './ui'

export const QUIET_ACTION =
  'text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline disabled:opacity-50'

export function RowForm({
  intent,
  alertId,
  children,
  extra,
  about,
}: {
  intent: string
  alertId: number
  children: string
  extra?: { readonly name: string; readonly value: string }
  /** What the button acts on, for a reader that hears it out of its row. */
  about?: string | undefined
}) {
  const busy = useBusy()
  return (
    <Form method="post">
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="alertId" value={alertId} />
      {extra === undefined ? null : <input type="hidden" name={extra.name} value={extra.value} />}
      <button
        type="submit"
        aria-label={about === undefined ? undefined : `${children}: ${about}`}
        disabled={busy}
        className={QUIET_ACTION}
      >
        {children}
      </button>
    </Form>
  )
}

export function ConfirmForm({
  summary,
  note,
  confirm,
  children,
  summaryLabel,
  className = 'shrink-0',
}: {
  summary: string
  note: string
  confirm: string
  children: ReactNode
  /** What is removed, for a reader that hears the summary out of its row. */
  summaryLabel?: string | undefined
  className?: string
}) {
  const busy = useBusy()
  return (
    <details className={className}>
      <summary
        aria-label={summaryLabel}
        className="w-fit cursor-pointer text-xs text-ink-faint transition-colors hover:text-down"
      >
        {summary}
      </summary>
      <div className="mt-2.5 space-y-2.5">
        <p className="max-w-sm text-xs leading-relaxed text-ink-soft">{note}</p>
        <Form method="post">
          {children}
          <Button variant="quiet" className="text-down hover:border-down" disabled={busy}>
            {confirm}
          </Button>
        </Form>
      </div>
    </details>
  )
}
