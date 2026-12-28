import { ARTIFACT_TYPE_LABELS, ARTIFACT_TYPES } from '@portfolio/shared'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Form, Link } from 'react-router'
import { phrase, rich, said, t } from '../i18n/text'
import type { ChecklistItemRow, ChecklistScore } from '../lib/checklist-items'
import { formatDay, formatNumber } from '../lib/formats'
import { ConfirmForm } from './alert-forms'
import { controlClass, DateField, DecimalField, Disclosure, TextareaField } from './form'
import { Button, Dash, Money, useBusy } from './ui'

export const UPLOAD_CAP = phrase('Files up to 25 MB.')

export interface ResearchTag {
  readonly id: number
  readonly name: string
  readonly color: string | null
}

export interface IndicatorItem {
  readonly label: string
  readonly value: number | null
  readonly suffix: string
}

export interface ResearchUpdate {
  readonly id: string
  readonly date: string | null
  readonly note: string
  readonly priceAtUpdate: number | null
}

export interface ArtifactRow {
  readonly id: number
  readonly type: string
  readonly typeLabel: string
  readonly year: number | null
  readonly filename: string
  readonly filesize: number | null
  readonly notes: string | null
}

const KB = 1024
const SIZE_UNITS = ['B', 'kB', 'MB', 'GB']

export function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes < 0) {
    return '—'
  }
  let size = bytes
  let unit = 0
  while (size >= KB && unit < SIZE_UNITS.length - 1) {
    size /= KB
    unit += 1
  }
  return `${formatNumber(size, unit === 0 ? 0 : 1)} ${SIZE_UNITS[unit]}`
}

export function TagChips({ tags }: { tags: readonly ResearchTag[] }) {
  if (tags.length === 0) {
    return null
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag.id}
          className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-2 py-px text-[11px] text-ink-soft"
        >
          <span
            aria-hidden={true}
            className="size-1.5 rounded-full"
            style={{ background: tag.color ?? 'var(--color-ink-faint)' }}
          />
          {tag.name}
        </span>
      ))}
    </span>
  )
}

export function ScoreBadge({ score }: { score: ChecklistScore }) {
  if (score.total === 0) {
    return <Dash />
  }
  return (
    <span
      className="tnum inline-flex items-baseline gap-0.5 font-mono text-xs text-ink-soft"
      title={t('{met} of {total} checklist points met', { met: score.met, total: score.total })}
    >
      {score.met}
      <span className="text-ink-faint">/{score.total}</span>
    </span>
  )
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4">
      <h2 className="font-display text-xl font-medium tracking-tightest">{children}</h2>
      {aside === undefined ? null : <div className="text-xs text-ink-faint">{aside}</div>}
    </div>
  )
}

export function ChecklistGrid({ items }: { items: readonly ChecklistItemRow[] }) {
  return (
    <ul className="grid gap-px overflow-hidden rounded-md border border-hairline bg-hairline sm:grid-cols-2">
      {items.map((item) => (
        <li key={item.key} className="flex gap-2.5 bg-surface p-3.5">
          <span
            aria-hidden={true}
            className={`mt-px w-3 shrink-0 text-center font-mono text-sm ${
              item.checked ? 'text-up' : 'text-ink-faint'
            }`}
          >
            {item.checked ? '✓' : '–'}
          </span>
          <div className="min-w-0">
            <p className={`text-sm ${item.checked ? 'font-medium text-ink' : 'text-ink-faint'}`}>
              {item.label}
              <span className="sr-only">{item.checked ? t(' — met') : t(' — not met')}</span>
            </p>
            {item.note === null ? null : (
              <p className="mt-1 text-xs leading-relaxed text-ink-soft">{item.note}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

export function IndicatorGrid({ items }: { items: readonly IndicatorItem[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-faint">
            {said(item.label)}
          </dt>
          <dd className="tnum mt-1 font-mono text-lg">
            {item.value === null ? (
              <Dash />
            ) : (
              <>
                {formatNumber(item.value, item.value % 1 === 0 ? 0 : 1)}
                {item.suffix === '' ? null : (
                  <span className="ml-0.5 text-[0.72em] text-ink-faint">{item.suffix}</span>
                )}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function UpdatesTimeline({
  updates,
  currency,
}: {
  updates: readonly ResearchUpdate[]
  currency: string
}) {
  if (updates.length === 0) {
    return <p className="text-sm text-ink-soft">{t('No updates logged yet.')}</p>
  }
  return (
    <ol className="space-y-0 border-l border-hairline pl-5">
      {updates.map((update) => (
        <li key={update.id} className="relative py-3 first:pt-0 last:pb-0">
          <span
            aria-hidden={true}
            className="absolute -left-[23px] top-4.5 size-1.5 rounded-full bg-ink-faint first:top-1.5"
          />
          <div className="flex flex-wrap items-baseline gap-x-3">
            <p className="tnum font-mono text-xs text-ink-faint">{formatDay(update.date) ?? '—'}</p>
            {update.priceAtUpdate === null ? null : (
              <p className="text-xs text-ink-soft">
                {rich('at {money}', {
                  money: <Money market={true} amount={update.priceAtUpdate} currency={currency} />,
                })}
              </p>
            )}
          </div>
          <p className="mt-1 whitespace-pre-line text-sm leading-relaxed">{update.note}</p>
        </li>
      ))}
    </ol>
  )
}

export function ArtifactList({ artifacts }: { artifacts: readonly ArtifactRow[] }) {
  if (artifacts.length === 0) {
    return (
      <p className="text-sm text-ink-soft">
        {t(
          'No documents filed. Reports, transcripts and models attached here stay private to this ledger.',
        )}
      </p>
    )
  }
  return (
    <ul className="divide-y divide-hairline">
      {artifacts.map((artifact) => (
        <li key={artifact.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-3">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-faint">
            {artifact.typeLabel}
          </span>
          {artifact.year === null ? null : (
            <span className="tnum font-mono text-xs text-ink-soft">{artifact.year}</span>
          )}
          <Link
            to={`/artifacts/${artifact.id}/file`}
            reloadDocument={true}
            className="min-w-0 flex-1 truncate text-sm text-accent underline underline-offset-2 decoration-accent/40 hover:decoration-accent"
          >
            {artifact.filename}
          </Link>
          <span className="tnum font-mono text-xs text-ink-faint">
            {formatBytes(artifact.filesize)}
          </span>
          <a
            href={`/artifacts/${artifact.id}/file?download=1`}
            download={true}
            className="text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline"
          >
            {t('Download')}
          </a>
          {artifact.notes === null ? null : (
            <p className="w-full text-xs text-ink-soft">{artifact.notes}</p>
          )}
          <ConfirmForm
            summary={t('Delete')}
            summaryLabel={t('Delete {name}', { name: artifact.filename })}
            note={t('The file is deleted for good. The note itself stays.')}
            confirm={t('Yes, delete it')}
            className="w-full"
          >
            <input type="hidden" name="intent" value="artifact-delete" />
            <input type="hidden" name="artifactId" value={artifact.id} />
          </ConfirmForm>
        </li>
      ))}
    </ul>
  )
}

function ControlLabel({ children }: { children: ReactNode }) {
  return (
    <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint">
      {children}
    </span>
  )
}

export function AddUpdateForm({ today, error }: { today: string; error: string | null }) {
  const busy = useBusy()
  return (
    <Disclosure
      summary={t('Add an update')}
      open={error !== null}
      className="mb-6 rounded-md border border-hairline bg-surface px-5 py-4"
    >
      <Form method="post">
        <input type="hidden" name="intent" value="update" />
        <div className="grid gap-4 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <DateField label={t('Date')} name="date" defaultValue={today} />
          <TextareaField
            label={t('Note')}
            name="note"
            rows={2}
            required={true}
            hint={t('What changed, and what it means for the thesis.')}
          />
          <DecimalField label={t('Price at the time')} name="priceAtUpdate" hint={t('Optional.')} />
        </div>
        {error === null ? null : (
          <p role="alert" className="mt-3 rounded-md bg-down/10 px-3 py-2 text-sm text-down">
            {said(error)}
          </p>
        )}
        <div className="mt-4">
          <Button variant="quiet" disabled={busy}>
            {busy ? t('Adding…') : t('Add update')}
          </Button>
        </div>
      </Form>
    </Disclosure>
  )
}

function DropZone({ children }: { children: ReactNode }) {
  const zone = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState(false)

  useEffect(() => {
    const node = zone.current
    const hover = (event: Event) => {
      event.preventDefault()
      setOver(true)
    }
    const leave = () => {
      setOver(false)
    }
    const accept = (event: Event) => {
      event.preventDefault()
      setOver(false)
      const dropped = (event as globalThis.DragEvent).dataTransfer?.files
      const input = node?.querySelector('input[type="file"]')
      if (input instanceof HTMLInputElement && dropped !== undefined && dropped.length > 0) {
        input.files = dropped
      }
    }
    const listeners: readonly (readonly [string, EventListener])[] = [
      ['dragover', hover],
      ['dragleave', leave],
      ['drop', accept],
    ]
    for (const [name, handler] of listeners) {
      node?.addEventListener(name, handler)
    }
    return () => {
      for (const [name, handler] of listeners) {
        node?.removeEventListener(name, handler)
      }
    }
  }, [])

  return (
    <div
      ref={zone}
      className={`rounded-md border border-dashed px-4 py-4 transition-colors ${
        over ? 'border-accent bg-accent-wash' : 'border-hairline'
      }`}
    >
      {children}
    </div>
  )
}

export function ArtifactUploadForm({ error }: { error: string | null }) {
  const busy = useBusy()
  return (
    <Disclosure
      summary={t('Attach a document')}
      open={error !== null}
      className="mt-5 border-t border-hairline pt-5"
    >
      <Form method="post" encType="multipart/form-data" className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <DropZone>
            <label className="block">
              <ControlLabel>{t('Document')}</ControlLabel>
              <input
                type="file"
                name="file"
                required={true}
                className="w-full text-sm text-ink-soft file:mr-3 file:rounded-md file:border file:border-hairline file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-ink hover:file:border-ink-faint"
              />
            </label>
            <p className="mt-2 text-xs text-ink-faint">
              {t('Drop a file here, or choose one.')} {said(UPLOAD_CAP)}
            </p>
          </DropZone>
        </div>
        <label className="block">
          <ControlLabel>{t('Type')}</ControlLabel>
          <select
            name="type"
            required={true}
            defaultValue="annual-report"
            className={controlClass(false)}
          >
            {ARTIFACT_TYPES.map((type) => (
              <option key={type} value={type}>
                {said(ARTIFACT_TYPE_LABELS[type])}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <ControlLabel>{t('Year')}</ControlLabel>
          <input
            type="number"
            name="year"
            min={1900}
            max={2200}
            step={1}
            placeholder={t('Optional')}
            className={controlClass(false)}
          />
        </label>
        <label className="block sm:col-span-2">
          <ControlLabel>{t('Notes')}</ControlLabel>
          <input
            type="text"
            name="notes"
            placeholder={t('Optional')}
            className={controlClass(false)}
          />
        </label>
        {error === null ? null : (
          <p
            role="alert"
            className="rounded-md bg-down/10 px-3 py-2 text-sm text-down sm:col-span-2"
          >
            {said(error)}
          </p>
        )}
        <div className="sm:col-span-2">
          <Button variant="quiet" disabled={busy}>
            {busy ? t('Uploading…') : t('Attach document')}
          </Button>
        </div>
      </Form>
    </Disclosure>
  )
}
