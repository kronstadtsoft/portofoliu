import { ambiguityNote, ECHOED_FIELD, echoOf, parseDecimal } from '@portfolio/shared'
import {
  type ChangeEventHandler,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Form, Link } from 'react-router'
import { rich, said, t } from '../i18n/text'
import { locale } from '../lib/formats'
import { type Draft, EDITED_FROM } from '../lib/ledger-fields'
import { type FieldErrors, type FormFailure, failureLines } from '../lib/payload-errors'
import { CURRENCY_OPTIONS, type SelectGroup, type SelectOption } from '../lib/select-options'
import { SignButtons, signKeys } from './sign-buttons'
import { Button, KICKER, useBusy } from './ui'

/** False until the page's script runs. A form then shows every field, needed or not. */
export function useHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => {
    setHydrated(true)
  }, [])
  return hydrated
}

const CONTROL_BASE =
  'rounded-md border bg-surface px-3 py-2 text-sm transition-colors placeholder:text-ink-faint'

const CONTROL_CLASS = `w-full ${CONTROL_BASE}`

function borderClass(invalid: boolean): string {
  return invalid ? 'border-down' : 'border-hairline'
}

/** The compact search box above a list. */
export const SEARCH_INPUT =
  'rounded-md border border-hairline bg-surface px-3 py-1.5 text-sm transition-colors placeholder:text-ink-faint'

export function controlClass(invalid: boolean, extra = ''): string {
  return `${CONTROL_CLASS} ${borderClass(invalid)} ${extra}`
}

export interface FieldProps {
  readonly label: string
  readonly name: string
  readonly error?: string | undefined
  readonly hint?: string | undefined
  readonly defaultValue?: string | undefined
  readonly required?: boolean | undefined
}

export function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (message === undefined) {
    return null
  }
  return (
    <p id={id} className="mt-1.5 text-xs text-down">
      {said(message)}
    </p>
  )
}

function Shell({
  label,
  name,
  hint,
  error,
  className = '',
  children,
}: {
  label: string
  name: string
  hint?: string | undefined
  error?: string | undefined
  className?: string | undefined
  children: ReactNode
}) {
  return (
    <div className={className}>
      <label htmlFor={name} className={`mb-1.5 block ${KICKER}`}>
        {label}
      </label>
      {children}
      {hint === undefined ? null : (
        <p id={`${name}-hint`} className="mt-1.5 text-xs text-ink-faint">
          {hint}
        </p>
      )}
      <FieldError id={`${name}-error`} message={error} />
    </div>
  )
}

function describedBy(
  name: string,
  hint: string | undefined,
  error: string | undefined,
): string | undefined {
  const ids: string[] = []
  if (hint !== undefined) {
    ids.push(`${name}-hint`)
  }
  if (error !== undefined) {
    ids.push(`${name}-error`)
  }
  return ids.length === 0 ? undefined : ids.join(' ')
}

function ariaOf(props: FieldProps) {
  return {
    id: props.name,
    name: props.name,
    required: props.required ?? false,
    'aria-invalid': props.error === undefined ? undefined : true,
    'aria-describedby': describedBy(props.name, props.hint, props.error),
  }
}

export function TextField({
  mono = false,
  type = 'text',
  placeholder,
  autoComplete,
  minLength,
  ...props
}: FieldProps & {
  mono?: boolean | undefined
  type?: 'text' | 'email' | 'password' | undefined
  placeholder?: string | undefined
  autoComplete?: string | undefined
  minLength?: number | undefined
}) {
  return (
    <Shell {...props}>
      <input
        {...ariaOf(props)}
        type={type}
        defaultValue={props.defaultValue}
        placeholder={placeholder}
        autoComplete={autoComplete}
        minLength={minLength}
        className={controlClass(props.error !== undefined, mono ? 'font-mono' : '')}
      />
    </Shell>
  )
}

function optionTags(options: readonly SelectOption[]) {
  return options.map((option) => (
    <option key={option.value} value={option.value}>
      {option.own === true ? option.label : said(option.label)}
    </option>
  ))
}

export function SelectField({
  options,
  groups = [],
  onPick,
  value,
  ...props
}: FieldProps & {
  options: readonly SelectOption[]
  groups?: readonly SelectGroup[] | undefined
  onPick?: ((value: string) => void) | undefined
  value?: string | undefined
}) {
  const select = useRef<HTMLSelectElement>(null)
  // A choice made before the page's script ran fired no event here, so it is read once.
  const readEarlyPick = useEffectEvent(() => {
    const picked = select.current?.value
    if (picked !== undefined && picked !== (value ?? props.defaultValue ?? picked)) {
      onPick?.(picked)
    }
  })
  useEffect(() => readEarlyPick(), [])
  return (
    <Shell {...props}>
      <select
        ref={select}
        {...ariaOf(props)}
        {...(value === undefined ? { defaultValue: props.defaultValue } : { value })}
        onChange={
          onPick === undefined
            ? undefined
            : (event) => {
                onPick(event.currentTarget.value)
              }
        }
        className={controlClass(props.error !== undefined)}
      >
        {optionTags(options)}
        {groups.map((group) =>
          group.options.length === 0 ? null : (
            <optgroup key={group.label} label={group.label}>
              {optionTags(group.options)}
            </optgroup>
          ),
        )}
      </select>
    </Shell>
  )
}

/** A longer text. With `signs`, a row of buttons puts its Markdown signs in. */
export function TextareaField({
  rows = 3,
  signs = false,
  ...props
}: FieldProps & { rows?: number | undefined; signs?: boolean | undefined }) {
  const area = useRef<HTMLTextAreaElement>(null)
  const hydrated = useHydrated()
  return (
    <Shell {...props}>
      {signs && hydrated ? <SignButtons area={area} /> : null}
      <textarea
        ref={area}
        onKeyDown={signs ? signKeys : undefined}
        {...ariaOf(props)}
        rows={rows}
        defaultValue={props.defaultValue}
        className={controlClass(props.error !== undefined, 'leading-relaxed')}
      />
    </Shell>
  )
}

export function FileField({
  accept,
  onChange,
  ...props
}: FieldProps & { accept: string; onChange?: ChangeEventHandler<HTMLInputElement> }) {
  return (
    <Shell {...props}>
      <input
        {...ariaOf(props)}
        type="file"
        accept={accept}
        onChange={onChange}
        className={controlClass(props.error !== undefined)}
      />
    </Shell>
  )
}

/**
 * What the field understood, under the field as the member types: the plain reading in quiet
 * text, an ambiguous one in a warning they cannot miss, and an unreadable one as an error.
 */
function DecimalEcho({ id, raw }: { id: string; raw: string }) {
  const entry = parseDecimal(raw)
  if (entry.kind === 'empty') {
    return <p id={id} aria-live="polite" className="sr-only" />
  }
  if (entry.kind === 'invalid') {
    return (
      <p id={id} aria-live="polite" className="mt-1.5 text-xs text-down">
        {said(entry.reason)}
      </p>
    )
  }
  if (entry.ambiguous !== null) {
    return (
      <p
        id={id}
        aria-live="polite"
        className="mt-1.5 rounded-md border border-flag px-3 py-2 text-xs font-medium text-flag-ink"
      >
        {said(ambiguityNote(entry.value, entry.ambiguous, locale()))}
      </p>
    )
  }
  return (
    <p id={id} aria-live="polite" className="mt-1.5 text-xs text-ink-faint">
      {rich('Read as <span>{echoOf}</span>', {
        span: (inner) => <span className="tnum font-medium text-ink-soft">{inner}</span>,
        echoOf: echoOf(entry.value, locale()),
      })}
    </p>
  )
}

/** The live reading of a decimal field: what it echoes and how its border marks it. */
function useDecimal(initial: string | undefined, error: string | undefined) {
  const [raw, setRaw] = useState(initial ?? '')
  const entry = parseDecimal(raw)
  const invalid = error !== undefined || entry.kind === 'invalid'
  const ambiguous = entry.kind === 'number' && entry.ambiguous !== null
  return { raw, setRaw, invalid, tone: ambiguous ? 'border-flag' : borderClass(invalid) }
}

function DecimalInput({
  id,
  name,
  defaultValue,
  required,
  invalid,
  describedBy: described,
  className,
  onRaw,
}: {
  id: string
  name: string
  defaultValue: string | undefined
  required: boolean
  invalid: boolean
  describedBy: string | undefined
  className: string
  onRaw: (raw: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [echoed, setEchoed] = useState(false)
  useEffect(() => {
    if (input.current !== null) {
      onRaw(input.current.value)
    }
    setEchoed(true)
  }, [onRaw])
  return (
    <>
      <input
        ref={input}
        id={id}
        name={name}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        required={required}
        defaultValue={defaultValue}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={described}
        onChange={(event) => {
          onRaw(event.currentTarget.value)
        }}
        className={className}
      />
      {echoed ? <input type="hidden" name={ECHOED_FIELD} value={name} /> : null}
    </>
  )
}

function joined(...ids: (string | undefined)[]): string | undefined {
  const present = ids.filter((id) => id !== undefined)
  return present.length === 0 ? undefined : present.join(' ')
}

/**
 * Money and quantities are typed as text and read by `parseDecimal`, never by the browser: a
 * number input silently drops or rewrites `1.234,56` depending on the browser's locale.
 */
export function DecimalField(props: FieldProps) {
  const { raw, setRaw, invalid, tone } = useDecimal(props.defaultValue, props.error)
  return (
    <Shell {...props}>
      <DecimalInput
        id={props.name}
        name={props.name}
        defaultValue={props.defaultValue}
        required={props.required ?? false}
        invalid={invalid}
        describedBy={joined(describedBy(props.name, props.hint, props.error), `${props.name}-echo`)}
        className={`${CONTROL_CLASS} ${tone} tnum font-mono`}
        onRaw={setRaw}
      />
      <DecimalEcho id={`${props.name}-echo`} raw={raw} />
    </Shell>
  )
}

interface Bounds {
  readonly step?: string | undefined
  readonly min?: number | undefined
  readonly max?: number | undefined
}

/** For whole counts, such as hours or days. Money and quantities use `DecimalField`. */
export function NumberField({ step = '1', min, max, ...props }: FieldProps & Bounds) {
  return (
    <Shell {...props}>
      <input
        {...ariaOf(props)}
        type="number"
        step={step}
        min={min}
        max={max}
        inputMode="numeric"
        defaultValue={props.defaultValue}
        className={controlClass(props.error !== undefined, 'tnum font-mono')}
      />
    </Shell>
  )
}

export function DateField({
  className,
  ...props
}: FieldProps & { className?: string | undefined }) {
  return (
    <Shell {...props} className={className}>
      <input
        {...ariaOf(props)}
        type="date"
        defaultValue={props.defaultValue}
        className={controlClass(props.error !== undefined, 'tnum font-mono')}
      />
    </Shell>
  )
}

export function CheckboxField({
  label,
  name,
  hint,
  defaultChecked = false,
}: {
  label: string
  name: string
  hint?: string | undefined
  defaultChecked?: boolean | undefined
}) {
  return (
    <div>
      <label htmlFor={name} className="flex items-start gap-2.5 text-sm">
        <input
          id={name}
          name={name}
          type="checkbox"
          value="true"
          defaultChecked={defaultChecked}
          aria-describedby={hint === undefined ? undefined : `${name}-hint`}
          className="mt-0.5 size-4 shrink-0 accent-accent"
        />
        <span>{label}</span>
      </label>
      {hint === undefined ? null : (
        <p id={`${name}-hint`} className="mt-1.5 pl-6.5 text-xs text-ink-faint">
          {hint}
        </p>
      )}
    </div>
  )
}

export function MoneyField({
  label,
  name,
  field = 'amount',
  errors,
  hint,
  amount,
  currency,
}: {
  label: string
  name: string
  field?: string | undefined
  errors: FieldErrors
  hint?: string | undefined
  amount?: string | undefined
  currency?: string | undefined
}) {
  const amountName = `${name}.${field}`
  const amountError = errors[amountName]
  const currencyError = errors[`${name}.currency`] ?? errors[name]
  const error = amountError ?? currencyError
  const { raw, setRaw, invalid, tone } = useDecimal(amount, error)
  return (
    <div>
      <label htmlFor={amountName} className={`mb-1.5 block ${KICKER}`}>
        {label}
      </label>
      <div className="flex gap-2">
        <DecimalInput
          id={amountName}
          name={amountName}
          defaultValue={amount}
          required={false}
          invalid={invalid}
          describedBy={joined(describedBy(name, hint, error), `${amountName}-echo`)}
          className={`${CONTROL_BASE} ${tone} w-full min-w-0 flex-1 tnum font-mono`}
          onRaw={setRaw}
        />
        <select
          key={currency}
          name={`${name}.currency`}
          aria-label={t('{label} currency', { label })}
          defaultValue={currency}
          className={`${CONTROL_BASE} ${borderClass(currencyError !== undefined)} w-24 shrink-0`}
        >
          {optionTags(CURRENCY_OPTIONS)}
        </select>
      </div>
      <DecimalEcho id={`${amountName}-echo`} raw={raw} />
      {hint === undefined ? null : (
        <p id={`${name}-hint`} className="mt-1.5 text-xs text-ink-faint">
          {hint}
        </p>
      )}
      <FieldError id={`${name}-error`} message={error} />
    </div>
  )
}

const INVALID_FIELD = ['input', 'select', 'textarea']
  .map((control) => `${control}[aria-invalid="true"]`)
  .join(', ')

/**
 * The top of every form after a refused save: the general message and every field message, so
 * nothing the CMS refused is left for the member to find.
 */
export function FailureNotice({ failure }: { failure: FormFailure }) {
  const lines = useMemo(() => failureLines(failure), [failure])
  const box = useRef<HTMLDivElement>(null)
  // Focus goes where the fix is: the first field the refusal marked in this form, or the notice
  // itself when the reason belongs to no field on the page.
  useEffect(() => {
    if (lines.length === 0) {
      return
    }
    const fields = box.current?.closest('form')?.querySelectorAll<HTMLElement>(INVALID_FIELD) ?? []
    const shown = [...fields].find((field) => field.closest('[hidden]') === null)
    const target = shown ?? box.current
    target?.focus()
  }, [lines])
  if (lines.length === 0) {
    return null
  }
  return (
    <div
      ref={box}
      tabIndex={-1}
      role="alert"
      className="rounded-md border border-flag/70 bg-surface px-5 py-4 text-ink-soft outline-none"
    >
      {lines.length === 1 ? (
        <p className="max-w-lg text-sm leading-relaxed">{said(lines[0] ?? '')}</p>
      ) : (
        <>
          <p className="max-w-lg text-sm leading-relaxed">
            {t('That was not saved, for these reasons:')}
          </p>
          <ul className="mt-2 max-w-lg list-disc space-y-1 pl-5 text-sm leading-relaxed">
            {lines.map((line) => (
              <li key={line}>{said(line)}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function Disclosure({
  summary,
  open = false,
  className = 'rounded-md border border-hairline px-4 py-3',
  children,
}: {
  summary: string
  open?: boolean | undefined
  className?: string
  children: ReactNode
}) {
  return (
    <details open={open} className={className}>
      <summary className="cursor-pointer text-sm text-ink-soft transition-colors hover:text-ink">
        {summary}
      </summary>
      <div className="mt-4 space-y-4">{children}</div>
    </details>
  )
}

/**
 * Carries the row's `updatedAt` from when the form opened, so a save over a newer one is caught.
 * A reload of the page's data while the form is open (adding an alert beside it, say) must not
 * move the stamp: the typed values are still the old ones. Only a refused save moves it.
 */
export function EditedFrom({ opened, refused }: { opened: string; refused: Draft | null }) {
  const returned = refused?.[EDITED_FROM] ?? ''
  const [stamp, setStamp] = useState(returned === '' ? opened : returned)
  if (returned !== '' && returned !== stamp) {
    setStamp(returned)
  }
  return <input type="hidden" name={EDITED_FROM} value={stamp} />
}

/** Delete behind a disclosure: it opens on what will go, and only then offers the button. */
export function ConfirmDelete({
  summary,
  advice,
  lines,
}: {
  summary: string
  advice?: string | undefined
  lines: readonly string[]
}) {
  return (
    <details className="border-t border-hairline pt-5">
      <summary className="cursor-pointer text-sm text-ink-faint transition-colors hover:text-down">
        {summary}
      </summary>
      <div className="mt-4 max-w-md space-y-3 text-sm leading-relaxed">
        {advice === undefined ? null : <p className="text-ink">{said(advice)}</p>}
        {lines.map((line) => (
          <p key={line} className="text-ink-soft">
            {said(line)}
          </p>
        ))}
        <Form method="post">
          <input type="hidden" name="intent" value="delete" />
          <Button variant="quiet" className="text-down hover:border-down">
            {t('Yes, delete it')}
          </Button>
        </Form>
      </div>
    </details>
  )
}

export function SubmitRow({
  label,
  busyLabel,
  cancelTo,
  cancelLabel = t('Cancel'),
  intent,
}: {
  label: string
  busyLabel: string
  cancelTo: string
  cancelLabel?: string | undefined
  intent?: string | undefined
}) {
  const busy = useBusy(intent)
  const caption = busy ? busyLabel : label
  return (
    <div className="flex flex-wrap items-center gap-5 border-t border-hairline pt-5">
      <Button disabled={busy}>{caption}</Button>
      <Link
        to={cancelTo}
        className="text-sm text-ink-soft underline-offset-2 hover:text-ink hover:underline"
      >
        {cancelLabel}
      </Link>
    </div>
  )
}
