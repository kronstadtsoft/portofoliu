import {
  RESEARCH_STATUS_LABELS,
  RESEARCH_STATUSES,
  VALUATION_METHOD_LABELS,
  VALUATION_METHODS,
  type ValuationStamp,
} from '@portfolio/shared'
import type { ReactNode } from 'react'
import { phrase, said, t } from '../i18n/text'
import type { TemplateChoice } from '../lib/checklist-templates'
import type { Draft } from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import {
  FORMATTED_NOTE,
  INDICATOR_FIELDS,
  INDICATOR_FORM_LABELS,
  PROSE_HINTS,
  type ProseSection,
  REVISION_REASON_HINT,
  valueHintFor,
} from '../lib/research-fields'
import { optionsFrom, type SelectOption } from '../lib/select-options'
import { BUY_ZONE_HINT, BuyZoneFields } from './buy-zone-ui'
import { ChecklistFields } from './checklist-ui'
import { DecimalField, MoneyField, SelectField, TextareaField, TextField } from './form'
import { type ResearchTag, SectionTitle } from './research-ui'
import { RichText } from './richtext'
import { ScenarioFields } from './scenario-ui'
import { KICKER } from './ui'

const STATUS_OPTIONS = optionsFrom(RESEARCH_STATUSES, RESEARCH_STATUS_LABELS)

const METHOD_OPTIONS: readonly SelectOption[] = [
  { value: '', label: phrase('Not chosen') },
  ...optionsFrom(VALUATION_METHODS, VALUATION_METHOD_LABELS),
]

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-hairline pt-7">
      <SectionTitle>{title}</SectionTitle>
      <div className="space-y-5">{children}</div>
    </section>
  )
}

function TagChoice({ tag, checked }: { tag: ResearchTag; checked: boolean }) {
  return (
    <label
      htmlFor={`tag-${tag.id}`}
      className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-hairline px-2.5 py-1 text-xs text-ink-soft transition-colors hover:border-ink-faint has-[:checked]:border-accent has-[:checked]:bg-accent-wash has-[:checked]:text-accent"
    >
      <input
        id={`tag-${tag.id}`}
        type="checkbox"
        name="tags"
        value={String(tag.id)}
        defaultChecked={checked}
        className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full"
      />
      <span
        aria-hidden={true}
        className="size-1.5 rounded-full"
        style={{ background: tag.color ?? 'var(--color-ink-faint)' }}
      />
      {tag.name}
    </label>
  )
}

export function TagPicker({
  tags,
  checked,
  draft,
  error,
}: {
  tags: readonly ResearchTag[]
  checked: ReadonlySet<number>
  draft: Draft
  error: string | undefined
}) {
  return (
    <fieldset className="border-0 p-0">
      <legend className={`mb-1.5 ${KICKER}`}>{t('Tags')}</legend>
      {tags.length === 0 ? (
        <p className="mb-2.5 text-xs text-ink-faint">
          {t('No tags yet. Name one below and it is created with this note.')}
        </p>
      ) : (
        <div className="mb-3 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <TagChoice key={tag.id} tag={tag} checked={checked.has(tag.id)} />
          ))}
        </div>
      )}
      <TextField
        label={t('New tag')}
        name="newTag"
        defaultValue={draft['newTag']}
        placeholder={t('Optional')}
        hint={t('Created and attached when you save. Separate several with commas.')}
        error={error}
      />
    </fieldset>
  )
}

function FormattedProse({ section }: { section: ProseSection }) {
  return (
    <div className="space-y-2">
      <p className={KICKER}>{said(section.label)}</p>
      <div className="rounded-md border border-hairline bg-surface px-5 py-4">
        <RichText value={section.doc} className="max-w-prose" />
      </div>
      <p className="max-w-prose text-xs leading-relaxed text-ink-faint">{said(FORMATTED_NOTE)}</p>
    </div>
  )
}

export function ProseFields({
  sections,
  draft,
  errors,
}: {
  sections: readonly ProseSection[]
  draft: Draft
  errors: FieldErrors
}) {
  return (
    <>
      {sections.map((section) =>
        section.editable ? (
          <Section key={section.key} title={said(section.label)}>
            <TextareaField
              label={said(section.label)}
              name={section.key}
              rows={8}
              signs={true}
              defaultValue={draft[section.key] ?? section.text}
              hint={said(PROSE_HINTS[section.key])}
              error={errors[section.key]}
            />
          </Section>
        ) : (
          <Section key={section.key} title={said(section.label)}>
            <FormattedProse section={section} />
          </Section>
        ),
      )}
    </>
  )
}

export function IndicatorFields({ draft, errors }: { draft: Draft; errors: FieldErrors }) {
  return (
    <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
      {INDICATOR_FIELDS.map((field) => (
        <DecimalField
          key={field.key}
          label={said(INDICATOR_FORM_LABELS[field.key])}
          name={`indicators.${field.key}`}
          defaultValue={draft[`indicators.${field.key}`]}
          error={errors[`indicators.${field.key}`]}
        />
      ))}
    </div>
  )
}

export function ResearchFields({
  draft,
  errors,
  tags,
  checked,
  sections,
  baseCurrency,
  templates,
  zoneStamp,
}: {
  draft: Draft
  errors: FieldErrors
  tags: readonly ResearchTag[]
  checked: ReadonlySet<number>
  sections: readonly ProseSection[]
  baseCurrency: string
  templates: readonly TemplateChoice[]
  zoneStamp: ValuationStamp | null
}) {
  const valueCurrency = draft['intrinsicValue.currency'] ?? ''
  const shownCurrency = valueCurrency === '' ? baseCurrency : valueCurrency
  return (
    <>
      <div className="space-y-5">
        <TextField
          label={t('Company')}
          name="company"
          required={true}
          defaultValue={draft['company']}
          error={errors['company']}
        />
        <div className="grid gap-5 sm:grid-cols-3">
          <TextField
            label={t('Ticker')}
            name="ticker"
            mono={true}
            defaultValue={draft['ticker']}
            hint={t('How you refer to it, e.g. ASML')}
            error={errors['ticker']}
          />
          <TextField
            label={t('Symbol')}
            name="quoteSymbol"
            mono={true}
            defaultValue={draft['quoteSymbol']}
            hint={t('As the price feed knows it, e.g. ASML.AS. Leave empty for no live price.')}
            error={errors['quoteSymbol']}
          />
          <SelectField
            label={t('Status')}
            name="status"
            options={STATUS_OPTIONS}
            defaultValue={draft['status'] ?? 'watchlist'}
            error={errors['status']}
          />
        </div>
        <TagPicker tags={tags} checked={checked} draft={draft} error={errors['tags']} />
        <TextareaField
          label={t('Description')}
          name="description"
          defaultValue={draft['description']}
          hint={t('One paragraph: what the business actually does.')}
          error={errors['description']}
        />
      </div>

      <ProseFields sections={sections} draft={draft} errors={errors} />

      <Section title={t('Valuation')}>
        <MoneyField
          label={t('Intrinsic value')}
          name="intrinsicValue"
          field="valuePerShare"
          amount={draft['intrinsicValue.valuePerShare']}
          currency={shownCurrency}
          hint={valueHintFor(draft['quoteSymbol'])}
          errors={errors}
        />
        <SelectField
          label={t('Method')}
          name="intrinsicValue.method"
          options={METHOD_OPTIONS}
          defaultValue={draft['intrinsicValue.method'] ?? ''}
          error={errors['intrinsicValue.method']}
        />
        <TextareaField
          label={t('Valuation notes')}
          name="intrinsicValue.notes"
          rows={2}
          defaultValue={draft['intrinsicValue.notes']}
          error={errors['intrinsicValue.notes']}
        />
        <TextField
          label={t('Revision note')}
          name="revisionReason"
          defaultValue={draft['revisionReason']}
          placeholder={t('Optional')}
          hint={said(REVISION_REASON_HINT)}
          error={errors['revisionReason']}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <DecimalField
            label={t('Expected return %')}
            name="expectedReturn.annualizedPct"
            defaultValue={draft['expectedReturn.annualizedPct']}
            hint={t('Annualized.')}
            error={errors['expectedReturn.annualizedPct']}
          />
          <DecimalField
            label={t('Horizon years')}
            name="expectedReturn.horizonYears"
            defaultValue={draft['expectedReturn.horizonYears']}
            error={errors['expectedReturn.horizonYears']}
          />
        </div>
        <TextareaField
          label={t('Expected return notes')}
          name="expectedReturn.notes"
          rows={2}
          defaultValue={draft['expectedReturn.notes']}
          error={errors['expectedReturn.notes']}
        />
      </Section>

      <Section title={t('Buy zone')}>
        <BuyZoneFields draft={draft} errors={errors} stamp={zoneStamp} currency={shownCurrency} />
        <p className="max-w-prose text-xs leading-relaxed text-ink-faint">{said(BUY_ZONE_HINT)}</p>
      </Section>

      <Section title={t('Scenarios')}>
        <p className="max-w-prose text-sm leading-relaxed text-ink-soft">
          {t(
            'What a share is worth in each outcome, in {shownCurrency}. Probabilities need not sum to 100 — the note says so when they do not.',
            { shownCurrency },
          )}
        </p>
        <ScenarioFields draft={draft} errors={errors} />
      </Section>

      <Section title={t('Checklist')}>
        <ChecklistFields draft={draft} errors={errors} templates={templates} />
      </Section>

      <Section title={t('Indicators')}>
        <IndicatorFields draft={draft} errors={errors} />
      </Section>
    </>
  )
}
