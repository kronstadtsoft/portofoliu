import {
  HOLDING_KIND_LABELS,
  HOLDING_KINDS,
  HOLDING_LIFECYCLE_LABELS,
  HOLDING_LIFECYCLES,
  type HoldingKind,
  LIABILITY_KIND,
} from '@portfolio/shared'
import type { InstrumentMatch } from '@portfolio/shared/instruments'
import { type ReactNode, useState } from 'react'
import { phrase, said, t } from '../i18n/text'
import {
  type Draft,
  defaultAccountFor,
  defaultValuationFor,
  HELD_DIRECTLY,
  HELD_DIRECTLY_LABEL,
} from '../lib/ledger-fields'
import type { FieldErrors } from '../lib/payload-errors'
import { type AccountOption, optionsFrom, type SelectOption } from '../lib/select-options'
import {
  DecimalField,
  Disclosure,
  MoneyField,
  SelectField,
  TextareaField,
  TextField,
  useHydrated,
} from './form'
import { InstrumentFinder } from './instrument-finder'
import { KICKER } from './ui'

const KIND_OPTIONS = optionsFrom(HOLDING_KINDS, HOLDING_KIND_LABELS)

const LIFECYCLE_OPTIONS = optionsFrom(HOLDING_LIFECYCLES, HOLDING_LIFECYCLE_LABELS)

/** Kinds with no market that could suspend or delist them. */
const NEVER_TRADED: ReadonlySet<string> = new Set<HoldingKind>(['cash', 'real-estate', 'liability'])

const LIFECYCLE_HINT = phrase(
  'Delisted stops the last price counting toward net worth. Switch to valued by hand, zero included, to record what it ended up worth. Suspended keeps valuing it. Leave it trading normally if you are unsure.',
)

const DIRECT_OPTION: SelectOption = { value: HELD_DIRECTLY, label: HELD_DIRECTLY_LABEL }

const CHOICES = [
  {
    value: 'price-feed',
    label: phrase('Priced by feed'),
    note: phrase('The price feed fetches the price of this symbol for you.'),
  },
  {
    value: 'manual',
    label: phrase('Valued by hand'),
    note: phrase('A figure you write down and revisit.'),
  },
] as const

function ValuationChoice({
  choice,
  current,
  onPick,
}: {
  choice: (typeof CHOICES)[number]
  current: string
  onPick: (value: string) => void
}) {
  const active = current === choice.value
  return (
    <label
      htmlFor={`valuation-${choice.value}`}
      className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-3.5 py-3 transition-colors ${
        active ? 'border-accent bg-accent-wash' : 'border-hairline hover:border-ink-faint'
      }`}
    >
      <input
        id={`valuation-${choice.value}`}
        type="radio"
        name="valuation"
        value={choice.value}
        aria-label={said(choice.label)}
        checked={active}
        onChange={() => {
          onPick(choice.value)
        }}
        className="mt-0.5 size-4 shrink-0 accent-accent"
      />
      <span>
        <span className="block text-sm font-medium">{said(choice.label)}</span>
        <span className="mt-0.5 block text-xs text-ink-soft">{said(choice.note)}</span>
      </span>
    </label>
  )
}

function Branch({ shown, children }: { shown: boolean; children: ReactNode }) {
  return (
    <div hidden={!shown} className="space-y-5">
      {children}
    </div>
  )
}

function quantityOf(draft: Draft, fallback: string): string {
  const manual = draft['valuation'] === 'manual'
  const candidates = [
    manual ? draft['manualQuantity'] : draft['feedQuantity'],
    manual ? draft['feedQuantity'] : draft['manualQuantity'],
    draft['quantity'],
  ]
  return candidates.find((value) => value !== undefined && value !== '') ?? fallback
}

export function HoldingFields({
  draft,
  errors,
  accounts,
  baseCurrency,
  findable = false,
}: {
  draft: Draft
  errors: FieldErrors
  accounts: readonly AccountOption[]
  baseCurrency: string
  /** Offers the search that fills in the name, kind and symbol. */
  findable?: boolean
}) {
  const initialKind = draft['kind'] ?? 'stock'
  const [kind, setKind] = useState(initialKind)
  const [valuation, setValuation] = useState(draft['valuation'] ?? defaultValuationFor(initialKind))
  const [pickedAccount, setPickedAccount] = useState(draft['account'])
  const savedLifecycle = draft['lifecycle'] ?? 'active'
  const [lifecycle, setLifecycle] = useState(savedLifecycle)
  const [found, setFound] = useState<InstrumentMatch | null>(null)
  // Counted, so that picking the same listing again fills the fields again.
  const [picks, setPicks] = useState(0)
  const hydrated = useHydrated()

  const owed = kind === LIABILITY_KIND
  const feed = !owed && (!hydrated || valuation === 'price-feed')
  const manual = owed || !hydrated || valuation === 'manual'
  const notes = draft['notes'] ?? ''
  const cost = draft['costBasis.amount'] ?? ''
  const multiplier = draft['unitMultiplier'] ?? '1'

  return (
    <>
      {findable ? (
        <InstrumentFinder
          onPick={(match) => {
            setFound(match)
            setPicks(picks + 1)
            setKind(match.kind)
            setValuation('price-feed')
          }}
        />
      ) : null}
      <SelectField
        label={t('Account')}
        name="account"
        options={[DIRECT_OPTION, ...accounts]}
        value={pickedAccount ?? defaultAccountFor(kind, accounts)}
        onPick={setPickedAccount}
        error={errors['account']}
      />
      <TextField
        key={`name-${picks}`}
        label={t('Name')}
        name="name"
        required={true}
        defaultValue={found?.name ?? draft['name']}
        error={errors['name']}
      />
      <SelectField
        key={`kind-${picks}`}
        label={t('Kind')}
        name="kind"
        options={KIND_OPTIONS}
        defaultValue={found?.kind ?? initialKind}
        error={errors['kind']}
        onPick={(next) => {
          setKind(next)
          setValuation(defaultValuationFor(next))
        }}
      />

      {NEVER_TRADED.has(kind) && savedLifecycle === 'active' ? null : (
        <SelectField
          label={t('Status')}
          name="lifecycle"
          options={LIFECYCLE_OPTIONS}
          value={lifecycle}
          onPick={setLifecycle}
          hint={said(LIFECYCLE_HINT)}
          error={errors['lifecycle']}
        />
      )}

      {owed ? (
        <p className="text-xs text-ink-soft">
          {t(
            'A liability is always valued by hand — nothing prices a mortgage. Enter the balance still owed as a positive figure; net worth subtracts it.',
          )}
        </p>
      ) : (
        <fieldset className="border-0 p-0">
          <legend className={`mb-1.5 ${KICKER}`}>{t('Valuation')}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {CHOICES.map((choice) => (
              <ValuationChoice
                key={choice.value}
                choice={choice}
                current={valuation}
                onPick={setValuation}
              />
            ))}
          </div>
        </fieldset>
      )}

      <Branch shown={feed}>
        <TextField
          key={`symbol-${picks}`}
          label={t('Symbol')}
          name="symbol"
          mono={true}
          defaultValue={found?.symbol ?? draft['symbol']}
          hint={t(
            'As the price feed knows it, e.g. VWRA.L. Checked against the price sources on save.',
          )}
          error={errors['symbol']}
        />
        <DecimalField
          label={t('Quantity')}
          name="feedQuantity"
          required={feed && hydrated}
          defaultValue={quantityOf(draft, '')}
          error={feed ? errors['quantity'] : undefined}
        />
        <Disclosure summary={t('Advanced')} open={multiplier !== '1'}>
          <DecimalField
            label={t('Unit multiplier')}
            name="unitMultiplier"
            defaultValue={multiplier}
            hint={t(
              'value = price × quantity × multiplier. Gold held in grams against a per-ounce feed needs 0.0321507.',
            )}
            error={errors['unitMultiplier']}
          />
        </Disclosure>
      </Branch>

      <Branch shown={manual}>
        <MoneyField
          label={owed ? t('Balance owed') : t('Current value')}
          name="manualValue"
          amount={draft['manualValue.amount']}
          currency={draft['manualValue.currency'] ?? baseCurrency}
          hint={
            owed
              ? t('What is still outstanding today, as a positive number.')
              : t('What the whole holding is worth today.')
          }
          errors={errors}
        />
        <Disclosure summary={t('Advanced')} open={errors['quantity'] !== undefined}>
          <DecimalField
            label={t('Quantity')}
            name="manualQuantity"
            defaultValue={quantityOf(draft, '1')}
            hint={t('Left at 1 for anything valued as a whole.')}
            error={manual ? errors['quantity'] : undefined}
          />
        </Disclosure>
      </Branch>

      <Disclosure summary={t('Cost basis')} open={cost !== ''}>
        <MoneyField
          label={t('Cost basis')}
          name="costBasis"
          amount={cost}
          currency={draft['costBasis.currency'] ?? baseCurrency}
          hint={t('Total paid, not per unit.')}
          errors={errors}
        />
      </Disclosure>

      <Disclosure summary={t('Notes')} open={notes !== ''}>
        <TextareaField
          label={t('Notes')}
          name="notes"
          defaultValue={notes}
          error={errors['notes']}
        />
      </Disclosure>
    </>
  )
}
