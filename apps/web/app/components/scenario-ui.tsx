import { useState } from 'react'
import { Form } from 'react-router'
import { t } from '../i18n/text'
import { formatNumber, formatSignedPct } from '../lib/formats'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { MAX_SCENARIOS, type ScenarioSeed, scenarioSeeds } from '../lib/research-scenarios'
import { DecimalField, TextareaField, TextField } from './form'
import { Button, Dash, KICKER, Money, toneFor, useBusy } from './ui'

const EMPTY_SEED = {
  name: '',
  valuePerShare: '',
  probabilityPct: '',
  note: '',
  errorPrefix: null,
}

export function AddScenariosForm() {
  const busy = useBusy()
  return (
    <Form method="post" className="rounded-md border border-hairline bg-surface px-5 py-4">
      <input type="hidden" name="intent" value="scenarios" />
      <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
        {t(
          'No scenarios yet. Start with bear, base and bull at 25 / 50 / 25 and write what a share is worth in each — the expected value and the up/down ratio follow from them.',
        )}
      </p>
      <div className="mt-4">
        <Button variant="quiet" disabled={busy}>
          {busy ? t('Adding…') : t('Add scenarios')}
        </Button>
      </div>
    </Form>
  )
}

function ScenarioRowLine({
  row,
  currency,
  extreme,
}: {
  row: ScenarioLine
  currency: string
  extreme: string | null
}) {
  return (
    <li className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5">
      <span className="min-w-24 text-sm font-medium">
        {row.name}
        {extreme === null ? null : (
          <span className="ml-1.5 text-[11px] font-normal text-ink-faint">{extreme}</span>
        )}
      </span>
      <span className="tnum font-mono text-sm">
        {row.valuePerShare === null ? (
          <Dash />
        ) : (
          <Money market={true} amount={row.valuePerShare} currency={currency} />
        )}
      </span>
      <span className="tnum font-mono text-xs text-ink-faint">
        {row.probabilityPct === null ? '—' : `${formatNumber(row.probabilityPct, 0)}%`}
      </span>
      {row.note === null ? null : (
        <span className="w-full whitespace-pre-line text-xs leading-relaxed text-ink-soft">
          {row.note}
        </span>
      )}
    </li>
  )
}

export interface ScenarioLine {
  readonly id: string
  readonly name: string
  readonly valuePerShare: number | null
  readonly probabilityPct: number | null
  readonly note: string | null
}

export interface ScenarioSummary {
  readonly rows: readonly ScenarioLine[]
  readonly expectedValue: number | null
  readonly probabilitySum: number
  readonly probabilityWarning: boolean
  readonly lowestId: string | null
  readonly highestId: string | null
  readonly downsideAtBearPct: number | null
  readonly upsideDownsideRatio: number | null
  readonly allUpside: boolean
  readonly allDownside: boolean
}

// A scenario already named after its place, such as "Bear", needs no second word for it.
function extremeLabel(row: ScenarioLine, summary: ScenarioSummary): string | null {
  const name = row.name.toLowerCase()
  const named = (...words: readonly [english: string, shown: string]): string | null =>
    words.some((word) => name.includes(word)) ? null : words[1]
  if (row.id === summary.lowestId) {
    return named('bear', t('bear'))
  }
  return row.id === summary.highestId ? named('bull', t('bull')) : null
}

function RatioValue({ summary }: { summary: ScenarioSummary }) {
  if (summary.allUpside) {
    return <span className="text-sm text-up">{t('all upside')}</span>
  }
  if (summary.allDownside) {
    return <span className="text-sm text-down">{t('all downside')}</span>
  }
  return summary.upsideDownsideRatio === null ? (
    <Dash />
  ) : (
    <span className="tnum font-mono">{formatNumber(summary.upsideDownsideRatio, 2)}×</span>
  )
}

export function ScenarioPanel({
  summary,
  currency,
}: {
  summary: ScenarioSummary
  currency: string
}) {
  return (
    <div className="rounded-md border border-hairline bg-surface px-5 py-4">
      <ul className="divide-y divide-hairline">
        {summary.rows.map((row) => (
          <ScenarioRowLine
            key={row.id}
            row={row}
            currency={currency}
            extreme={extremeLabel(row, summary)}
          />
        ))}
      </ul>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-hairline pt-4 sm:grid-cols-3">
        <div>
          <dt className={KICKER}>{t('Expected value')}</dt>
          <dd className="tnum mt-1 font-mono text-lg">
            {summary.expectedValue === null ? (
              <Dash />
            ) : (
              <Money market={true} amount={summary.expectedValue} currency={currency} />
            )}
          </dd>
        </div>
        <div>
          <dt className={KICKER}>{t('Downside at bear')}</dt>
          <dd className="tnum mt-1 font-mono text-lg">
            {summary.downsideAtBearPct === null ? (
              <Dash />
            ) : (
              <span className={toneFor(summary.downsideAtBearPct)}>
                {formatSignedPct(summary.downsideAtBearPct)}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className={KICKER}>{t('Upside / downside')}</dt>
          <dd className="mt-1 text-lg">
            <RatioValue summary={summary} />
          </dd>
        </div>
      </dl>
      {summary.probabilityWarning ? (
        <p role="status" className="mt-4 text-xs leading-relaxed text-down">
          {t(
            summary.expectedValue === null
              ? 'The probabilities sum to {number}%, not 100%. Write one against each scenario and the expected value follows from them.'
              : 'The probabilities sum to {number}%, not 100%. The expected value above is normalised by that sum, so it still reads as a value per share.',
            { number: formatNumber(summary.probabilitySum, 1) },
          )}
        </p>
      ) : null}
    </div>
  )
}

function ScenarioEditorRow({
  seed,
  index,
  errors,
  onRemove,
}: {
  seed: ScenarioSeed
  index: number
  errors: FieldErrors
  onRemove: () => void
}) {
  const prefix = `scenarios.${index}`
  const errorFor = (field: string): string | undefined =>
    seed.errorPrefix === null ? undefined : errors[`${seed.errorPrefix}.${field}`]
  return (
    <li className="rounded-md border border-hairline px-4 py-3.5">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_7rem_auto]">
        <TextField
          label={t('Name')}
          name={`${prefix}.name`}
          defaultValue={seed.name}
          placeholder={t('Bear')}
          error={errorFor('name')}
        />
        <DecimalField
          label={t('Value per share')}
          name={`${prefix}.valuePerShare`}
          defaultValue={seed.valuePerShare}
          error={errorFor('valuePerShare')}
        />
        <DecimalField
          label={t('Probability %')}
          name={`${prefix}.probabilityPct`}
          defaultValue={seed.probabilityPct}
          error={errorFor('probabilityPct')}
        />
        <div className="flex items-end pb-1">
          <button
            type="button"
            onClick={onRemove}
            className="text-xs text-ink-faint underline-offset-2 hover:text-down hover:underline"
          >
            {t('Remove')}
          </button>
        </div>
      </div>
      <div className="mt-3">
        <TextareaField
          label={t('Note')}
          rows={2}
          name={`${prefix}.note`}
          defaultValue={seed.note}
          error={errorFor('note')}
        />
      </div>
    </li>
  )
}

export function ScenarioFields({ draft, errors }: { draft: Draft; errors: FieldErrors }) {
  const [seeds, setSeeds] = useState<readonly ScenarioSeed[]>(() => scenarioSeeds(draft))
  const [nextKey, setNextKey] = useState(MAX_SCENARIOS)

  const add = () => {
    setSeeds((current) => [...current, { ...EMPTY_SEED, key: `row-${nextKey}` }])
    setNextKey((current) => current + 1)
  }

  return (
    <div className="space-y-4">
      {seeds.length === 0 ? (
        <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
          {t('No scenarios yet. Add bear, base and bull and the expected value follows from them.')}
        </p>
      ) : (
        <ul className="space-y-3">
          {seeds.map((seed, index) => (
            <ScenarioEditorRow
              key={seed.key}
              seed={seed}
              index={index}
              errors={errors}
              onRemove={() => {
                setSeeds((current) => current.filter((row) => row.key !== seed.key))
              }}
            />
          ))}
        </ul>
      )}
      {seeds.length >= MAX_SCENARIOS ? (
        <p className="text-xs text-ink-faint">{t('Six scenarios is the most a note carries.')}</p>
      ) : (
        <button
          type="button"
          onClick={add}
          className="text-sm text-accent underline underline-offset-2"
        >
          {t('Add a scenario')}
        </button>
      )}
    </div>
  )
}
