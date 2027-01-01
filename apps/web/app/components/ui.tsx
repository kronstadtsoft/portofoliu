import { priceDigits, RESEARCH_STATUS_LABELS, type ResearchStatus } from '@portfolio/shared'
import { type ComponentProps, type ReactNode, useEffect, useRef } from 'react'
import { Link, useNavigation } from 'react-router'
import { said, spoken, t } from '../i18n/text'
import { formatNumber, formatSignedPct, rounded, type Since } from '../lib/formats'
import { Masked, useAmounts } from './amounts'

export const KICKER = 'text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint'

export const CODE_VALUE =
  'block select-all break-all rounded-md border border-hairline bg-surface px-3 py-2 font-mono text-sm'

const ACCENT_LINK =
  'text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent'

export const FOOTER_LINK = 'underline-offset-2 transition-colors hover:text-ink hover:underline'

/** A small text action whose hit area reaches past the word to a comfortable target. */
/** A name that opens its page, in the size and colour of the text around it. */
export const NAME_LINK =
  'underline decoration-ink-faint/50 underline-offset-4 transition-colors hover:text-accent'

export const QUIET_LINK =
  "relative text-xs text-ink-faint underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[''] hover:text-ink hover:underline"

export function AccentLink({
  to,
  href,
  external = false,
  children,
}: {
  to?: string
  href?: string
  external?: boolean
  children: ReactNode
}) {
  if (to !== undefined) {
    return (
      <Link to={to} className={ACCENT_LINK}>
        {children}
      </Link>
    )
  }
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={ACCENT_LINK}>
      {children} <span aria-hidden="true">↗</span>
      <span className="sr-only"> {t('(opens in a new tab)')}</span>
    </a>
  ) : (
    <a href={href} className={ACCENT_LINK}>
      {children}
    </a>
  )
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-md border border-hairline bg-surface ${className}`}>{children}</div>
  )
}

export function PageHeading({
  kicker,
  title,
  aside,
}: {
  kicker?: ReactNode
  title: string
  aside?: ReactNode
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
      <div>
        {kicker === undefined ? null : <p className={`mb-1 ${KICKER}`}>{kicker}</p>}
        <h1 tabIndex={-1} className="font-display text-3xl font-medium tracking-tightest">
          {title}
        </h1>
      </div>
      {aside === undefined ? null : (
        <div className="flex flex-wrap items-center gap-2 max-sm:w-full" data-print="hide">
          {aside}
        </div>
      )}
    </header>
  )
}

const NOTICE_TONES = {
  quiet: 'border-hairline text-ink-soft',
  warn: 'border-flag/70 text-ink-soft',
  alert: 'border-down/40 text-down',
} as const

export type NoticeTone = keyof typeof NOTICE_TONES

/**
 * The one shape every view uses to say something went wrong or is missing. Four
 * divergent notice blocks used to say the same thing four ways.
 */
export function Notice({
  title,
  tone = 'quiet',
  children,
}: {
  title?: string
  tone?: NoticeTone
  children: ReactNode
}) {
  return (
    <div
      role={tone === 'alert' ? 'alert' : undefined}
      className={`rounded-md border bg-surface px-5 py-4 ${NOTICE_TONES[tone]}`}
    >
      {title === undefined ? null : <p className={`mb-1 ${KICKER}`}>{said(title)}</p>}
      <div className="max-w-lg text-sm leading-relaxed">{spoken(children)}</div>
    </div>
  )
}

/** The one shape every view uses when there is simply nothing to show yet. */
export function EmptyState({
  title,
  children,
  action,
  className = '',
}: {
  title: string
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <Card className={`flex flex-col justify-center gap-1.5 px-6 py-8 ${className}`}>
      <p className={KICKER}>{title}</p>
      <p className="max-w-sm text-sm leading-relaxed text-ink-soft">{children}</p>
      {action === undefined ? null : <div className="mt-2">{action}</div>}
    </Card>
  )
}

/**
 * A sum of money. `owed` prints a balance owed as the negative it is in the sum, so a column of
 * assets and debts adds up by eye.
 */
export function Money({
  amount,
  currency,
  className = '',
  whole = false,
  display = false,
  owed = false,
  market = false,
}: {
  amount: number
  currency: string
  className?: string
  whole?: boolean
  display?: boolean
  owed?: boolean
  /** A price or a value per share, which stays visible while the member's own sums are hidden. */
  market?: boolean
}) {
  const { hidden } = useAmounts()
  const digits = whole ? 0 : market ? priceDigits(amount) : 2
  const figure =
    hidden && !market ? <Masked /> : formatNumber(owed ? -Math.abs(amount) : amount, digits)
  const face = display ? 'font-display' : 'font-mono'
  const code = display
    ? 'ml-2 font-mono text-base font-medium text-ink-faint sm:text-lg'
    : 'ml-1 text-[0.72em] font-medium text-ink-faint'
  return (
    <span className={`tnum ${face} ${owed ? 'text-ink-soft' : ''} ${className}`}>
      {figure}
      <span className={code}>{currency}</span>
    </span>
  )
}

/** The placeholder every view uses where a figure is simply absent. */
export function Dash() {
  return <span className="text-ink-faint">—</span>
}

/**
 * Green above zero, red below, quiet at zero or when there is no figure at all, judged on the
 * figure as shown to `digits` places.
 */
export function toneFor(value: number | null, digits = 1): string {
  const shown = value === null ? 0 : rounded(value, digits)
  if (value === null || shown === 0) {
    return 'text-ink-faint'
  }
  return shown > 0 ? 'text-up' : 'text-down'
}

const DELTA_DIGITS = 2

export function Delta({ pct }: { pct: number }) {
  return (
    <span className={`tnum font-mono text-sm ${toneFor(pct, DELTA_DIGITS)}`}>
      {formatSignedPct(pct, DELTA_DIGITS)}
    </span>
  )
}

export function Stat({
  label,
  children,
  footnote,
}: {
  label: string
  children: ReactNode
  footnote?: ReactNode
}) {
  return (
    <div>
      <p className={KICKER}>{label}</p>
      <p className="mt-1.5 font-display text-lg font-medium tracking-tightest min-[400px]:text-2xl">
        {children}
      </p>
      {footnote === undefined ? null : (
        <p className="mt-1 max-w-56 text-xs text-ink-soft">{footnote}</p>
      )}
    </div>
  )
}

const PILL_TONES: Record<ResearchStatus, string> = {
  watchlist: 'bg-accent-wash text-accent',
  researching: 'bg-flag/8 text-flag-ink',
  owned: 'bg-up/8 text-up',
  passed: 'bg-hairline text-ink-soft',
}

export function StatusPill({ status }: { status: ResearchStatus }) {
  return (
    <span
      className={`inline-flex rounded-full border border-transparent px-2.5 py-0.5 text-xs font-medium ${PILL_TONES[status]}`}
    >
      {said(RESEARCH_STATUS_LABELS[status])}
    </span>
  )
}

export function StaleFlag({
  since,
  label = t('not refreshed since'),
  title = t('Stale. No refresh has succeeded since {stamp}. The figure may be out of date.', {
    stamp: since.stamp,
  }),
}: {
  since: Since
  label?: string
  title?: string
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5 text-xs text-flag" title={title}>
      <span aria-hidden={true} className="size-1.5 shrink-0 rounded-full bg-flag" />
      <span>
        {label} <span className="sm:hidden">{since.day}</span>
        <span className="hidden sm:inline">{since.stamp}</span>
      </span>
    </span>
  )
}

export function CurrencyChip({ code }: { code: string }) {
  return (
    <span className="inline-flex rounded-sm border border-hairline px-1.5 py-px font-mono text-[10px] tracking-wide text-ink-soft">
      {code}
    </span>
  )
}

const BUTTON_BASE = 'whitespace-nowrap rounded-md px-4 py-2 text-sm font-medium transition-all'

const BUTTON_TONES = {
  primary: 'border border-accent bg-accent text-on-accent hover:opacity-90',
  quiet: 'border border-hairline text-ink-soft hover:border-ink-faint hover:text-ink',
} as const

type ButtonVariant = keyof typeof BUTTON_TONES

export function useBusy(intent?: string): boolean {
  const navigation = useNavigation()
  const posting = navigation.state !== 'idle' && navigation.formMethod === 'POST'
  return posting && (intent === undefined || navigation.formData?.get('intent') === intent)
}

export interface Choice {
  readonly key: string
  readonly name: string
  readonly to: string
}

/** A row of links that change what one part of the page shows. */
export function ChoiceLinks({
  label,
  choices,
  chosen,
}: {
  label: string
  choices: readonly Choice[]
  chosen: string
}) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-1 gap-y-1" data-print="hide">
      {choices.map(({ key, name, to }) => (
        <Link
          key={key}
          to={to}
          preventScrollReset={true}
          aria-current={key === chosen ? 'page' : undefined}
          className={`relative rounded-[5px] px-2 py-1 text-xs whitespace-nowrap after:absolute after:-inset-y-2 after:inset-x-0 after:content-[''] ${
            key === chosen
              ? 'bg-accent-wash font-medium text-accent'
              : 'text-ink-soft hover:text-ink'
          }`}
        >
          {name}
        </Link>
      ))}
    </nav>
  )
}

export function Button({
  variant = 'primary',
  type = 'submit',
  className = '',
  ...rest
}: ComponentProps<'button'> & { variant?: ButtonVariant }) {
  return (
    <button
      type={type}
      className={`${BUTTON_BASE} disabled:opacity-50 ${BUTTON_TONES[variant]} ${className}`}
      {...rest}
    />
  )
}

export function ButtonLink({
  to,
  variant = 'primary',
  reloadDocument = false,
  label,
  children,
}: {
  to: string
  variant?: ButtonVariant
  reloadDocument?: boolean
  /** The spoken name, where several links on a page read the same. */
  label?: string
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      aria-label={label}
      reloadDocument={reloadDocument}
      className={`inline-block ${BUTTON_BASE} ${BUTTON_TONES[variant]}`}
    >
      {children}
    </Link>
  )
}

export function Field({
  label,
  name,
  id = name,
  type = 'text',
  autoComplete,
  placeholder,
  required = true,
  minLength,
  defaultValue,
  readOnly = false,
  hint,
  invalid = false,
}: {
  label: string
  name: string
  id?: string
  type?: 'text' | 'email' | 'password'
  autoComplete?: string
  placeholder?: string
  required?: boolean
  minLength?: number
  defaultValue?: string
  readOnly?: boolean
  hint?: string
  invalid?: boolean
}) {
  const hintId = `${id}-hint`
  const border = invalid ? 'border-down' : 'border-hairline'
  return (
    <div className="block">
      <label htmlFor={id} className={`mb-1.5 block ${KICKER}`}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        required={required}
        minLength={minLength}
        defaultValue={defaultValue}
        readOnly={readOnly}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        aria-describedby={hint === undefined ? undefined : hintId}
        className={`w-full rounded-md border bg-surface px-3.5 py-2.5 text-sm transition-colors placeholder:text-ink-faint read-only:text-ink-soft ${border}`}
      />
      {hint === undefined ? null : (
        <span id={hintId} className="mt-1.5 block text-xs text-ink-faint">
          {hint}
        </span>
      )}
    </div>
  )
}

// Chrome's autofill skips type="hidden", so a password manager would not see this field.
export function HiddenUsername({ value }: { value: string }) {
  return (
    <input
      type="text"
      name="username"
      autoComplete="username"
      value={value}
      readOnly={true}
      tabIndex={-1}
      aria-hidden="true"
      className="sr-only"
    />
  )
}

export function AddressField({ email }: { email: string | null }) {
  return email === null ? (
    <HiddenUsername value="" />
  ) : (
    <Field
      label={t('Email')}
      name="username"
      type="email"
      autoComplete="username"
      defaultValue={email}
      readOnly={true}
      required={false}
    />
  )
}

export function FormAlert({ children }: { children: ReactNode }) {
  const target = useRef<HTMLDivElement>(null)
  useEffect(() => {
    target.current?.focus()
  }, [])
  return (
    <div ref={target} tabIndex={-1}>
      <Notice tone="alert">{children}</Notice>
    </div>
  )
}

export function FormNotice({ message }: { message: string | null }) {
  if (message === null) {
    return null
  }
  return <Notice tone="warn">{message}</Notice>
}

export function SavedNotice({ to, children }: { to: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-4 rounded-md border border-hairline bg-surface px-5 py-4">
      <p className="text-sm leading-relaxed text-ink-soft">{children}</p>
      <Link to={to} className={QUIET_LINK}>
        {t('Dismiss')}
      </Link>
    </div>
  )
}
