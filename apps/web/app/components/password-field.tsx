import { PASSWORD_RULES_ATTRIBUTE, type PasswordContext, passwordProblem } from '@portfolio/shared'
import { useEffect, useId, useRef, useState } from 'react'
import { phrase, said, t } from '../i18n/text'
import { KICKER } from './ui'

export const MISMATCH_MESSAGE = phrase('Those two passwords are not the same.')

const ROOMY = 'px-3.5 py-2.5'

const COMPACT = 'px-3 py-2'

function problemOf(input: HTMLInputElement, rule: PasswordContext | null, matches: string | null) {
  if (input.value === '') {
    return null
  }
  if (matches !== null) {
    const other = input.form?.elements.namedItem(matches)
    return other instanceof HTMLInputElement && other.value !== input.value
      ? MISMATCH_MESSAGE
      : null
  }
  return rule === null ? null : passwordProblem(input.value, rule)
}

/**
 * A password input with a show/hide switch. Given `rule`, it applies the same password rule
 * the CMS enforces as the member types; given `matches`, it checks it repeats that field. Either
 * way the browser will not submit the form while the field is wrong, and focuses it instead.
 */
export function PasswordField({
  label,
  name,
  autoComplete,
  hint,
  error,
  rule = null,
  matches = null,
  compact = false,
  invalid = false,
}: {
  label: string
  name: string
  autoComplete: 'current-password' | 'new-password'
  hint?: string | undefined
  error?: string | null | undefined
  rule?: PasswordContext | null
  matches?: string | null
  compact?: boolean
  invalid?: boolean
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const [shown, setShown] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)

  const check = (field: HTMLInputElement) => {
    const found = problemOf(field, rule, matches)
    field.setCustomValidity(found === null ? '' : said(found))
    setProblem(found)
  }

  useEffect(() => {
    const form = input.current?.form
    if (matches === null || form === null || form === undefined) {
      return undefined
    }
    const recheck = () => {
      if (input.current !== null) {
        check(input.current)
      }
    }
    form.addEventListener('input', recheck)
    return () => form.removeEventListener('input', recheck)
  })

  // A refusal from the server lands focus on the first field it names, so a keyboard or screen
  // reader user starts where the fix is.
  useEffect(() => {
    const field = input.current
    if (error === null || error === undefined || field === null) {
      return
    }
    if (field.form?.querySelector('[aria-invalid="true"]') === field) {
      field.focus()
    }
  }, [error])

  const message = error ?? (touched ? problem : null)
  const hintId = `${id}-hint`
  const messageId = `${id}-error`
  const describedBy = [hint === undefined ? null : hintId, message === null ? null : messageId]
    .filter((part) => part !== null)
    .join(' ')
  const flagged = invalid || message !== null
  const border = flagged ? 'border-down' : 'border-hairline'

  return (
    <div className="block">
      <label htmlFor={id} className={`mb-1.5 block ${KICKER}`}>
        {label}
      </label>
      <div className="relative">
        <input
          ref={input}
          id={id}
          name={name}
          type={shown ? 'text' : 'password'}
          required={true}
          autoComplete={autoComplete}
          {...(autoComplete === 'new-password' ? { passwordrules: PASSWORD_RULES_ATTRIBUTE } : {})}
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={flagged ? true : undefined}
          aria-describedby={describedBy === '' ? undefined : describedBy}
          onInput={(event) => check(event.currentTarget)}
          onBlur={() => setTouched(true)}
          onInvalid={() => setTouched(true)}
          className={`w-full rounded-md border bg-surface pr-16 text-sm transition-colors ${
            compact ? COMPACT : ROOMY
          } ${border}`}
        />
        <button
          type="button"
          aria-controls={id}
          onClick={() => setShown((value) => !value)}
          className="absolute inset-y-0 right-0 rounded-r-md px-3 text-xs font-medium text-ink-soft transition-colors hover:text-ink"
        >
          {shown ? t('Hide') : t('Show')}
          <span className="sr-only"> {t('password')}</span>
        </button>
      </div>
      {hint === undefined ? null : (
        <p id={hintId} className="mt-1.5 text-xs text-ink-faint">
          {hint}
        </p>
      )}
      {message === null ? null : (
        <p id={messageId} className="mt-1.5 text-xs text-down">
          {said(message)}
        </p>
      )}
    </div>
  )
}
