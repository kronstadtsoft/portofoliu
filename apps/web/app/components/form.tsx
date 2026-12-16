import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { FieldErrors } from '../lib/payload-errors'
import { CURRENCY_OPTIONS, type SelectGroup, type SelectOption } from '../lib/select-options'
import { Button, KICKER, useBusy } from './ui'

const CONTROL_BASE =
  'rounded-md border bg-surface px-3 py-2 text-sm transition-colors placeholder:text-ink-faint'

const CONTROL_CLASS = `w-full ${CONTROL_BASE}`

function borderClass(invalid: boolean): string {
  return invalid ? 'border-down' : 'border-hairline'
}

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

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (message === undefined) {
    return null
  }
  return (
    <p id={id} className="mt-1.5 text-xs text-down">
      {message}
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
      {option.label}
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
  return (
    <Shell {...props}>
      <select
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

export function TextareaField({ rows = 3, ...props }: FieldProps & { rows?: number | undefined }) {
  return (
    <Shell {...props}>
      <textarea
        {...ariaOf(props)}
        rows={rows}
        defaultValue={props.defaultValue}
        className={controlClass(props.error !== undefined, 'leading-relaxed')}
      />
    </Shell>
  )
}

interface Bounds {
  readonly step?: string | undefined
  readonly min?: number | undefined
  readonly max?: number | undefined
}

export function NumberField({ step = 'any', min, max, ...props }: FieldProps & Bounds) {
  return (
    <Shell {...props}>
      <input
        {...ariaOf(props)}
        type="number"
        step={step}
        min={min}
        max={max}
        inputMode="decimal"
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
  return (
    <div>
      <label htmlFor={amountName} className={`mb-1.5 block ${KICKER}`}>
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={amountName}
          name={amountName}
          type="number"
          step="any"
          inputMode="decimal"
          defaultValue={amount}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={describedBy(name, hint, error)}
          className={controlClass(error !== undefined, 'min-w-0 flex-1 tnum font-mono')}
        />
        <select
          name={`${name}.currency`}
          aria-label={`${label} currency`}
          defaultValue={currency}
          className={`${CONTROL_BASE} ${borderClass(currencyError !== undefined)} w-24 shrink-0`}
        >
          {optionTags(CURRENCY_OPTIONS)}
        </select>
      </div>
      {hint === undefined ? null : (
        <p id={`${name}-hint`} className="mt-1.5 text-xs text-ink-faint">
          {hint}
        </p>
      )}
      <FieldError id={`${name}-error`} message={error} />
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

export function SubmitRow({
  label,
  busyLabel,
  cancelTo,
  cancelLabel = 'Cancel',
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
